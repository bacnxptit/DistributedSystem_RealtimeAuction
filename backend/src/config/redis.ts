import fs from 'fs';
import path from 'path';
import Redis from 'ioredis';
import { config } from './env';

export const EXPIRING_ZSET = 'auctions:expiring';
export const AUCTION_CLOSED_CHANNEL = 'auction:closed';

export const auctionKey = (auctionId: string): string => `auction:${auctionId}`;
export const closeLockKey = (auctionId: string): string => `lock:close:${auctionId}`;

const placeBidLua = fs.readFileSync(
  path.resolve(__dirname, '../lua/place_bid.lua'),
  'utf8'
);

const closeAuctionLua = fs.readFileSync(
  path.resolve(__dirname, '../lua/close_auction.lua'),
  'utf8'
);

const releaseLockLua = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
else
  return 0
end
`;

export function createRedisClient(label: string): Redis {
  const client = new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    },
  });

  client.on('connect', () => {
    console.log(`[Redis:${label}] Connected`);
  });

  client.on('error', (err) => {
    console.error(`[Redis:${label}] Error:`, err.message);
  });

  return client;
}

export const redis = createRedisClient('main');

export async function waitForRedis(maxRetries = 30, delayMs = 1000): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const pong = await redis.ping();
      if (pong === 'PONG') {
        console.log('[Redis] Ready (PONG)');
        return;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Redis] Attempt ${attempt}/${maxRetries} failed: ${message}`);
    }
    if (attempt === maxRetries) {
      throw new Error('Could not connect to Redis after maximum retries');
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

export async function evalPlaceBid(
  auctionId: string,
  userId: string,
  amount: number,
  currentTimeMs: number
): Promise<string[]> {
  const result = await redis.eval(
    placeBidLua,
    2,
    auctionKey(auctionId),
    EXPIRING_ZSET,
    auctionId,
    userId,
    amount.toString(),
    currentTimeMs.toString()
  );
  return result as string[];
}

export async function evalCloseAuction(
  auctionId: string,
  currentTimeMs: number
): Promise<string[]> {
  const result = await redis.eval(
    closeAuctionLua,
    2,
    auctionKey(auctionId),
    EXPIRING_ZSET,
    auctionId,
    currentTimeMs.toString()
  );
  return result as string[];
}

export async function releaseLock(lockKey: string, lockValue: string): Promise<void> {
  try {
    await redis.eval(releaseLockLua, 1, lockKey, lockValue);
  } catch (err) {
    console.error('[Redis] Failed to release lock:', err);
  }
}

const HEARTBEAT_TTL_SEC = 5;
const HEARTBEAT_INTERVAL_MS = 2000;

export function startNodeHeartbeat(
  kind: 'node' | 'worker',
  name: string
): { stop: () => Promise<void> } {
  const key = `cluster:${kind}:${name}`;

  const beat = async () => {
    try {
      await redis.set(key, Date.now().toString(), 'EX', HEARTBEAT_TTL_SEC);
    } catch {
      // ignore transient heartbeat errors
    }
  };

  void beat();
  const timer = setInterval(() => {
    void beat();
  }, HEARTBEAT_INTERVAL_MS);

  return {
    stop: async () => {
      clearInterval(timer);
      try {
        await redis.del(key);
      } catch {
        // ignore cleanup error
      }
    },
  };
}

export async function getClusterStatus(): Promise<{
  appNodes: string[];
  workers: string[];
}> {
  const [nodeKeys, workerKeys] = await Promise.all([
    redis.keys('cluster:node:*'),
    redis.keys('cluster:worker:*'),
  ]);

  const appNodes = nodeKeys
    .map((k) => k.replace(/^cluster:node:/, ''))
    .sort();
  const workers = workerKeys
    .map((k) => k.replace(/^cluster:worker:/, ''))
    .sort();

  return { appNodes, workers };
}
