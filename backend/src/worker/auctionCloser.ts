import { v4 as uuidv4 } from 'uuid';
import { pool } from '../config/db';
import { config } from '../config/env';
import {
  AUCTION_CLOSED_CHANNEL,
  closeLockKey,
  evalCloseAuction,
  EXPIRING_ZSET,
  redis,
  releaseLock,
} from '../config/redis';
import { AuctionClosedPayload } from '../types';

export interface AuctionCloserHandle {
  stop: () => void;
}

const LOCK_TTL_MS = 10000;
const POLL_INTERVAL_MS = 1000;

async function closeExpiredAuction(auctionId: string): Promise<void> {
  const lockKey = closeLockKey(auctionId);
  const lockToken = `${config.workerName}:${uuidv4()}`;

  // Distributed lock: only one worker can close a given auction
  const acquired = await redis.set(lockKey, lockToken, 'PX', LOCK_TTL_MS, 'NX');
  if (acquired !== 'OK') {
    return;
  }

  try {
    const now = Date.now();
    const result = await evalCloseAuction(auctionId, now);
    const status = result[0];

    if (status === 'NOT_EXPIRED') {
      // Anti-sniping extended endTime between ZRANGEBYSCORE and Lua execution
      return;
    }

    if (status !== 'OK') {
      return;
    }

    const winnerId = result[1] ? result[1] : null;
    const finalPrice = Number(result[2] || 0);
    const bidCount = Number(result[3] || 0);
    const endTimeMs = Number(result[4] || now);

    await pool.query(
      `UPDATE auctions
       SET
         status = 'CLOSED',
         current_price = GREATEST(current_price, $2),
         highest_bidder_id = COALESCE($3, highest_bidder_id),
         winner_id = $3,
         bid_count = GREATEST(bid_count, $4),
         end_time = GREATEST(end_time, to_timestamp($5 / 1000.0))
       WHERE id = $1`,
      [auctionId, finalPrice, winnerId, bidCount, endTimeMs]
    );

    const closedPayload: AuctionClosedPayload = {
      auctionId,
      winnerId,
      finalPrice,
      bidCount,
      closedByWorker: config.workerName,
      closedAt: Date.now(),
    };

    // Broadcast via Redis Pub/Sub so every app-node notifies its connected WebSocket clients
    await redis.publish(AUCTION_CLOSED_CHANNEL, JSON.stringify(closedPayload));

    console.log(
      `[${config.workerName}] Closed auction ${auctionId} | winner=${winnerId || 'NONE'} | finalPrice=${finalPrice} | bids=${bidCount}`
    );
  } catch (err) {
    console.error(
      `[${config.workerName}] Error closing auction ${auctionId}:`,
      err
    );
  } finally {
    await releaseLock(lockKey, lockToken);
  }
}

export function startAuctionCloser(): AuctionCloserHandle {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const expiredIds = await redis.zrangebyscore(EXPIRING_ZSET, '-inf', now);
      if (expiredIds.length > 0) {
        for (const auctionId of expiredIds) {
          await closeExpiredAuction(auctionId);
        }
      }
    } catch (err) {
      console.error(`[${config.workerName}] Closer scan error:`, err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, POLL_INTERVAL_MS);

  console.log(
    `[${config.workerName}] Distributed Auction Closer started (interval=${POLL_INTERVAL_MS}ms)`
  );

  return {
    stop: () => {
      clearInterval(timer);
      console.log(`[${config.workerName}] Distributed Auction Closer stopped`);
    },
  };
}
