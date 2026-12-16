import http from 'http';
import express from 'express';
import cors from 'cors';
import { config } from './config/env';
import { closePostgres, waitForPostgres } from './config/db';
import { redis, startNodeHeartbeat, waitForRedis } from './config/redis';
import {
  createConnectedProducer,
  createKafkaClient,
  ensureKafkaTopic,
} from './config/kafka';
import { hydrateActiveAuctionsToRedis } from './services/auctionService';
import { setupSocketIO } from './socket';
import { createApiRouter } from './api/routes';

async function bootstrap(): Promise<void> {
  console.log(`[${config.nodeName}] Starting Auction API & WebSocket Node...`);

  await waitForPostgres();
  await waitForRedis();

  const kafka = createKafkaClient(config.nodeName);
  await ensureKafkaTopic(kafka);
  const kafkaProducer = await createConnectedProducer(kafka);

  await hydrateActiveAuctionsToRedis();
  const heartbeat = startNodeHeartbeat('node', config.nodeName);

  const app = express();
  app.use(cors());
  app.use(express.json());

  const httpServer = http.createServer(app);
  const socketCtx = await setupSocketIO(httpServer, kafkaProducer);

  app.use('/api', createApiRouter(kafkaProducer, socketCtx.io));

  app.get('/', (_req, res) => {
    res.json({
      service: 'distributed-auction-api',
      node: config.nodeName,
      status: 'running',
    });
  });

  httpServer.listen(config.port, () => {
    console.log(
      `[${config.nodeName}] Listening on port ${config.port} (stateless mode)`
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${config.nodeName}] Received ${signal}, shutting down gracefully...`);

    try {
      await heartbeat.stop();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await socketCtx.close();
      await kafkaProducer.disconnect();
      await redis.quit();
      await closePostgres();
      console.log(`[${config.nodeName}] Shutdown complete`);
      process.exit(0);
    } catch (err) {
      console.error(`[${config.nodeName}] Error during shutdown:`, err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error(`[${config.nodeName}] Fatal startup error:`, err);
  process.exit(1);
});
