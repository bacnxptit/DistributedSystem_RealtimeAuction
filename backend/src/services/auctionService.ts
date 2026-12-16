import { Producer } from 'kafkajs';
import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuidv4, validate as uuidValidate } from 'uuid';
import { pool } from '../config/db';
import { config } from '../config/env';
import {
  auctionKey,
  evalPlaceBid,
  EXPIRING_ZSET,
  redis,
} from '../config/redis';
import { AuctionDTO, BidDTO, BidEventPayload } from '../types';

export class BidError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly meta?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode: number,
    meta?: Record<string, unknown>
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.meta = meta;
  }
}

interface AuctionRow {
  id: string;
  title: string;
  description: string;
  start_price: string;
  min_increment: string;
  current_price: string;
  highest_bidder_id: string | null;
  winner_id: string | null;
  bid_count: number;
  status: 'PENDING' | 'ACTIVE' | 'CLOSED';
  duration_seconds: number;
  end_time: Date | null;
  created_at: Date;
}

interface BidRow {
  id: string;
  auction_id: string;
  user_id: string;
  amount: string;
  handled_by_node: string;
  created_at: Date;
}

const seedIfAbsentLua = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call(
    'HSET',
    KEYS[1],
    'status', ARGV[1],
    'currentPrice', ARGV[2],
    'minIncrement', ARGV[3],
    'highestBidderId', ARGV[4],
    'endTime', ARGV[5],
    'bidCount', ARGV[6],
    'durationSeconds', ARGV[8],
    'version', '0'
  )
  if ARGV[1] == 'ACTIVE' and tonumber(ARGV[5]) > 0 then
    redis.call('ZADD', KEYS[2], tonumber(ARGV[5]), ARGV[7])
  end
  return 1
end
return 0
`;

function mapRowWithRedis(
  row: AuctionRow,
  redisHash?: Record<string, string> | null
): AuctionDTO {
  const hasHotState = redisHash && Object.keys(redisHash).length > 0;
  const status = (
    hasHotState && redisHash.status ? redisHash.status : row.status
  ) as 'PENDING' | 'ACTIVE' | 'CLOSED';
  const currentPrice = hasHotState && redisHash.currentPrice
    ? Number(redisHash.currentPrice)
    : Number(row.current_price);
  const highestBidderId =
    hasHotState && redisHash.highestBidderId !== undefined
      ? redisHash.highestBidderId || null
      : row.highest_bidder_id;
  const bidCount =
    hasHotState && redisHash.bidCount !== undefined
      ? Number(redisHash.bidCount)
      : Number(row.bid_count || 0);
  const durationSeconds =
    hasHotState && redisHash.durationSeconds
      ? Number(redisHash.durationSeconds)
      : Number(row.duration_seconds || 60);

  let endTime: number | null = null;
  if (status !== 'PENDING') {
    if (hasHotState && redisHash.endTime && Number(redisHash.endTime) > 0) {
      endTime = Number(redisHash.endTime);
    } else if (row.end_time) {
      endTime = new Date(row.end_time).getTime();
    }
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startPrice: Number(row.start_price),
    minIncrement: Number(row.min_increment),
    currentPrice,
    highestBidderId,
    winnerId: status === 'CLOSED' ? row.winner_id || highestBidderId : null,
    bidCount,
    status,
    durationSeconds,
    endTime,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export async function hydrateActiveAuctionsToRedis(): Promise<void> {
  const { rows } = await pool.query<AuctionRow>(
    `SELECT * FROM auctions WHERE status IN ('PENDING', 'ACTIVE')`
  );

  let hydrated = 0;
  for (const row of rows) {
    const endTimeMs = row.end_time ? new Date(row.end_time).getTime() : 0;
    const inserted = await redis.eval(
      seedIfAbsentLua,
      2,
      auctionKey(row.id),
      EXPIRING_ZSET,
      row.status,
      Number(row.current_price).toString(),
      Number(row.min_increment).toString(),
      row.highest_bidder_id || '',
      endTimeMs.toString(),
      Number(row.bid_count || 0).toString(),
      row.id,
      Number(row.duration_seconds || 60).toString()
    );
    if (inserted === 1) {
      hydrated++;
    }
  }

  console.log(
    `[AuctionService] Checked ${rows.length} pending/active auctions in DB, hydrated ${hydrated} missing into Redis`
  );
}

export interface CreateAuctionInput {
  title: string;
  description?: string;
  startPrice: number;
  minIncrement: number;
  durationSeconds?: number;
  endTime?: string | number;
  autoStart?: boolean;
}

function validateDurationSeconds(raw: unknown): number {
  const durationSec = Math.round(Number(raw));
  if (!Number.isFinite(durationSec) || durationSec < 5 || durationSec > 86400 * 7) {
    throw new BidError(
      'INVALID_DURATION',
      'Thời lượng phiên đấu giá phải từ 5 giây đến 7 ngày',
      400
    );
  }
  return durationSec;
}

export async function createAuction(
  input: CreateAuctionInput,
  io?: SocketIOServer
): Promise<AuctionDTO> {
  const title = (input.title || '').trim();
  if (!title || title.length > 255) {
    throw new BidError('INVALID_TITLE', 'Biển số / tên phiên không hợp lệ', 400);
  }

  const startPrice = Math.round(Number(input.startPrice) * 100) / 100;
  const minIncrement = Math.round(Number(input.minIncrement) * 100) / 100;

  if (!Number.isFinite(startPrice) || startPrice < 0) {
    throw new BidError('INVALID_START_PRICE', 'Giá khởi điểm phải >= 0', 400);
  }
  if (!Number.isFinite(minIncrement) || minIncrement <= 0) {
    throw new BidError('INVALID_MIN_INCREMENT', 'Bước giá tối thiểu phải > 0', 400);
  }

  const autoStart = Boolean(input.autoStart || input.endTime !== undefined);
  let durationSec = validateDurationSeconds(input.durationSeconds ?? 60);
  let endTimeMs: number | null = null;

  if (autoStart) {
    if (input.endTime !== undefined && input.endTime !== null) {
      endTimeMs =
        typeof input.endTime === 'number'
          ? input.endTime
          : new Date(input.endTime).getTime();
      durationSec = Math.max(5, Math.round((endTimeMs - Date.now()) / 1000));
    } else {
      endTimeMs = Date.now() + durationSec * 1000;
    }

    if (!Number.isFinite(endTimeMs) || endTimeMs <= Date.now() + 3000) {
      throw new BidError(
        'INVALID_END_TIME',
        'Thời gian kết thúc phải lớn hơn thời điểm hiện tại ít nhất 3 giây',
        400
      );
    }
  }

  const id = uuidv4();
  const description = (input.description || '').trim();
  const status: 'PENDING' | 'ACTIVE' = autoStart ? 'ACTIVE' : 'PENDING';

  const { rows } = await pool.query<AuctionRow>(
    `INSERT INTO auctions (
      id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time
    ) VALUES ($1, $2, $3, $4, $5, $4, $6, $7, CASE WHEN $8::bigint IS NOT NULL THEN to_timestamp($8 / 1000.0) ELSE NULL END)
    RETURNING *`,
    [id, title, description, startPrice, minIncrement, status, durationSec, endTimeMs]
  );

  const row = rows[0];

  const redisFields = {
    status,
    currentPrice: startPrice.toString(),
    minIncrement: minIncrement.toString(),
    highestBidderId: '',
    endTime: endTimeMs ? endTimeMs.toString() : '0',
    bidCount: '0',
    durationSeconds: durationSec.toString(),
    version: '0',
  };

  const pipeline = redis.pipeline();
  pipeline.hset(auctionKey(id), redisFields);
  if (status === 'ACTIVE' && endTimeMs) {
    pipeline.zadd(EXPIRING_ZSET, endTimeMs, id);
  }
  await pipeline.exec();

  const auction = mapRowWithRedis(row, redisFields);

  if (io) {
    io.emit('auction_created', auction);
  }

  return auction;
}

export async function startAuction(
  auctionId: string,
  overrideDurationSeconds: number | undefined,
  io?: SocketIOServer
): Promise<AuctionDTO> {
  if (!uuidValidate(auctionId)) {
    throw new BidError('AUCTION_NOT_FOUND', 'Phiên đấu giá không tồn tại', 404);
  }

  const existing = await pool.query<AuctionRow>(
    `SELECT * FROM auctions WHERE id = $1`,
    [auctionId]
  );
  if (existing.rows.length === 0) {
    throw new BidError('AUCTION_NOT_FOUND', 'Phiên đấu giá không tồn tại', 404);
  }

  const current = existing.rows[0];
  if (current.status === 'ACTIVE') {
    throw new BidError('ALREADY_STARTED', 'Phiên đấu giá đang diễn ra', 409);
  }
  if (current.status === 'CLOSED') {
    throw new BidError('AUCTION_ENDED', 'Phiên đấu giá đã kết thúc', 400);
  }

  const durationSec =
    overrideDurationSeconds !== undefined
      ? validateDurationSeconds(overrideDurationSeconds)
      : Number(current.duration_seconds || 60);

  const endTimeMs = Date.now() + durationSec * 1000;

  const { rows } = await pool.query<AuctionRow>(
    `UPDATE auctions
     SET status = 'ACTIVE',
         duration_seconds = $2,
         end_time = to_timestamp($3 / 1000.0)
     WHERE id = $1
     RETURNING *`,
    [auctionId, durationSec, endTimeMs]
  );

  const row = rows[0];
  const pipeline = redis.pipeline();
  pipeline.hset(auctionKey(auctionId), {
    status: 'ACTIVE',
    durationSeconds: durationSec.toString(),
    endTime: endTimeMs.toString(),
  });
  pipeline.zadd(EXPIRING_ZSET, endTimeMs, auctionId);
  await pipeline.exec();

  const hash = await redis.hgetall(auctionKey(auctionId));
  const updated = mapRowWithRedis(row, hash);

  if (io) {
    io.emit('auction_updated', updated);
  }

  return updated;
}

export async function updateAuctionDuration(
  auctionId: string,
  newDurationSeconds: number,
  io?: SocketIOServer
): Promise<AuctionDTO> {
  if (!uuidValidate(auctionId)) {
    throw new BidError('AUCTION_NOT_FOUND', 'Phiên đấu giá không tồn tại', 404);
  }

  const durationSec = validateDurationSeconds(newDurationSeconds);

  const existing = await pool.query<AuctionRow>(
    `SELECT * FROM auctions WHERE id = $1`,
    [auctionId]
  );
  if (existing.rows.length === 0) {
    throw new BidError('AUCTION_NOT_FOUND', 'Phiên đấu giá không tồn tại', 404);
  }

  const current = existing.rows[0];
  if (current.status === 'CLOSED') {
    throw new BidError(
      'AUCTION_ENDED',
      'Không thể chỉnh thời gian cho phiên đã kết thúc',
      400
    );
  }

  let endTimeMs: number | null = null;
  if (current.status === 'ACTIVE') {
    endTimeMs = Date.now() + durationSec * 1000;
  }

  const { rows } = await pool.query<AuctionRow>(
    `UPDATE auctions
     SET duration_seconds = $2,
         end_time = CASE WHEN $3::bigint IS NOT NULL THEN to_timestamp($3 / 1000.0) ELSE end_time END
     WHERE id = $1
     RETURNING *`,
    [auctionId, durationSec, endTimeMs]
  );

  const pipeline = redis.pipeline();
  if (current.status === 'ACTIVE' && endTimeMs) {
    pipeline.hset(auctionKey(auctionId), {
      durationSeconds: durationSec.toString(),
      endTime: endTimeMs.toString(),
    });
    pipeline.zadd(EXPIRING_ZSET, endTimeMs, auctionId);
  } else {
    pipeline.hset(auctionKey(auctionId), {
      durationSeconds: durationSec.toString(),
    });
  }
  await pipeline.exec();

  const hash = await redis.hgetall(auctionKey(auctionId));
  const updated = mapRowWithRedis(rows[0], hash);

  if (io) {
    io.emit('auction_updated', updated);
  }

  return updated;
}

export async function listAuctions(): Promise<AuctionDTO[]> {
  const { rows } = await pool.query<AuctionRow>(
    `SELECT * FROM auctions ORDER BY (status = 'ACTIVE') DESC, (status = 'PENDING') DESC, created_at DESC`
  );

  if (rows.length === 0) {
    return [];
  }

  const pipeline = redis.pipeline();
  for (const row of rows) {
    pipeline.hgetall(auctionKey(row.id));
  }
  const results = await pipeline.exec();

  return rows.map((row, idx) => {
    const hash = results?.[idx]?.[1] as Record<string, string> | undefined;
    return mapRowWithRedis(row, hash);
  });
}

const nodeStatsKey = (auctionId: string): string => `auction:${auctionId}:node_stats`;

async function getNodeStats(auctionId: string): Promise<Record<string, number>> {
  const raw = await redis.hgetall(nodeStatsKey(auctionId));
  const stats: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    stats[k] = Number(v) || 0;
  }
  return stats;
}

export async function getAuctionDetail(
  auctionId: string
): Promise<{ auction: AuctionDTO; bids: BidDTO[]; nodeStats: Record<string, number> } | null> {
  if (!uuidValidate(auctionId)) {
    return null;
  }

  const [auctionRes, redisHash, bidsRes, redisNodeStats] = await Promise.all([
    pool.query<AuctionRow>(`SELECT * FROM auctions WHERE id = $1`, [auctionId]),
    redis.hgetall(auctionKey(auctionId)),
    pool.query<BidRow>(
      `SELECT id, auction_id, user_id, amount, handled_by_node, created_at
       FROM bids
       WHERE auction_id = $1
       ORDER BY amount DESC, created_at DESC
       LIMIT 50`,
      [auctionId]
    ),
    getNodeStats(auctionId),
  ]);

  if (auctionRes.rows.length === 0) {
    return null;
  }

  let nodeStats = redisNodeStats;
  if (Object.keys(nodeStats).length === 0 && bidsRes.rows.length > 0) {
    const dbStats = await pool.query<{ handled_by_node: string; cnt: string }>(
      `SELECT handled_by_node, COUNT(*)::text AS cnt
       FROM bids
       WHERE auction_id = $1
       GROUP BY handled_by_node`,
      [auctionId]
    );
    nodeStats = {};
    for (const r of dbStats.rows) {
      nodeStats[r.handled_by_node] = Number(r.cnt) || 0;
    }
  }

  const auction = mapRowWithRedis(auctionRes.rows[0], redisHash);
  const bids: BidDTO[] = bidsRes.rows.map((b) => ({
    id: b.id,
    auctionId: b.auction_id,
    userId: b.user_id,
    amount: Number(b.amount),
    handledByNode: b.handled_by_node,
    createdAt: new Date(b.created_at).getTime(),
  }));

  return { auction, bids, nodeStats };
}

export interface PlaceBidInput {
  auctionId: string;
  userId: string;
  amount: number;
  bidId?: string;
}

export async function placeBid(
  input: PlaceBidInput,
  kafkaProducer: Producer,
  io: SocketIOServer
): Promise<BidEventPayload> {
  const { auctionId } = input;
  const userId = (input.userId || '').trim();
  const amount = Math.round(Number(input.amount) * 100) / 100;
  const bidId =
    input.bidId && uuidValidate(input.bidId) ? input.bidId : uuidv4();

  if (!uuidValidate(auctionId)) {
    throw new BidError('AUCTION_NOT_FOUND', 'Phiên đấu giá không tồn tại', 404);
  }
  if (!userId || userId.length > 128) {
    throw new BidError('INVALID_USER', 'Vui lòng nhập UserID hợp lệ', 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new BidError('INVALID_AMOUNT', 'Số tiền đặt giá không hợp lệ', 400);
  }

  // Count every incoming bid request handled by this App Node for this room
  await redis.hincrby(nodeStatsKey(auctionId), config.nodeName, 1);

  const now = Date.now();
  const luaResult = await evalPlaceBid(auctionId, userId, amount, now);

  if (luaResult[0] !== 'OK') {
    const errCode = luaResult[1] || 'BID_FAILED';
    const currentPrice = luaResult[2] ? Number(luaResult[2]) : undefined;
    const minIncrement = luaResult[3] ? Number(luaResult[3]) : undefined;
    const highestBidderId = luaResult[4] || undefined;
    const endTime = luaResult[5] ? Number(luaResult[5]) : undefined;

    switch (errCode) {
      case 'AUCTION_NOT_FOUND':
        throw new BidError(errCode, 'Phiên đấu giá không tồn tại trên Redis', 404);
      case 'AUCTION_NOT_STARTED':
        throw new BidError(
          errCode,
          'Phiên đấu giá chưa bắt đầu — hãy nhấn "Bắt đầu đấu giá" để mở phòng',
          400,
          { currentPrice, minIncrement }
        );
      case 'AUCTION_ENDED':
        throw new BidError(errCode, 'Phiên đấu giá đã kết thúc', 400, {
          currentPrice,
          highestBidderId,
          endTime,
        });
      case 'BID_TOO_LOW': {
        const minRequired =
          currentPrice !== undefined && minIncrement !== undefined
            ? Math.round((currentPrice + minIncrement) * 100) / 100
            : undefined;
        throw new BidError(
          errCode,
          minRequired !== undefined
            ? `Giá đặt quá thấp! Tối thiểu phải từ ${Math.round(minRequired).toLocaleString('vi-VN')} ₫`
            : 'Giá đặt phải lớn hơn hoặc bằng giá hiện tại + bước giá tối thiểu',
          409,
          { currentPrice, minIncrement, minRequired, highestBidderId, endTime }
        );
      }
      case 'ALREADY_HIGHEST_BIDDER':
        throw new BidError(
          errCode,
          'Bạn đang là người trả giá cao nhất của phiên này',
          409,
          { currentPrice, highestBidderId, endTime }
        );
      default:
        throw new BidError(errCode, 'Không thể đặt giá', 400);
    }
  }

  const nodeStats = await getNodeStats(auctionId);

  const payload: BidEventPayload = {
    bidId,
    auctionId,
    userId,
    amount: Number(luaResult[1]),
    currentPrice: Number(luaResult[1]),
    highestBidderId: luaResult[2],
    bidCount: Number(luaResult[3]),
    version: Number(luaResult[4]),
    endTime: Number(luaResult[5]),
    extended: luaResult[6] === '1',
    timestamp: now,
    handledByNode: config.nodeName,
    nodeStats,
  };

  // Fan-out in real time across all app nodes via @socket.io/redis-adapter
  io.to(`auction:${auctionId}`).emit('bid_updated', payload);
  io.emit('auction_list_updated', {
    auctionId: payload.auctionId,
    currentPrice: payload.currentPrice,
    highestBidderId: payload.highestBidderId,
    bidCount: payload.bidCount,
    endTime: payload.endTime,
    extended: payload.extended,
    handledByNode: payload.handledByNode,
    timestamp: payload.timestamp,
  });

  // Publish asynchronously to Kafka partitioned by auctionId for strict per-auction ordering
  await kafkaProducer.send({
    topic: config.kafkaTopicBids,
    messages: [
      {
        key: auctionId,
        value: JSON.stringify(payload),
      },
    ],
  });

  return payload;
}
