import { config } from './config/env';
import { closePostgres, waitForPostgres } from './config/db';
import { redis, startNodeHeartbeat, waitForRedis } from './config/redis';
import { createKafkaClient, ensureKafkaTopic } from './config/kafka';
import { hydrateActiveAuctionsToRedis } from './services/auctionService';
import { startBidConsumer } from './worker/bidConsumer';
import { startAuctionCloser } from './worker/auctionCloser';

async function bootstrap(): Promise<void> {
  console.log(`[${config.workerName}] Starting Auction Worker Service...`);

  await waitForPostgres();
  await waitForRedis();

  const kafka = createKafkaClient(config.workerName);
  await ensureKafkaTopic(kafka);

  await hydrateActiveAuctionsToRedis();

  const consumerHandle = await startBidConsumer(kafka);
  const closerHandle = startAuctionCloser();
  const heartbeat = startNodeHeartbeat('worker', config.workerName);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(
      `[${config.workerName}] Received ${signal}, shutting down gracefully...`
    );

    try {
      await heartbeat.stop();
      closerHandle.stop();
      await consumerHandle.stop();
      await redis.quit();
      await closePostgres();
      console.log(`[${config.workerName}] Shutdown complete`);
      process.exit(0);
    } catch (err) {
      console.error(`[${config.workerName}] Error during shutdown:`, err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error(`[${config.workerName}] Fatal worker startup error:`, err);
  process.exit(1);
});
