import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Producer } from 'kafkajs';
import { config } from '../config/env';
import {
  AUCTION_CLOSED_CHANNEL,
  createRedisClient,
} from '../config/redis';
import { AuctionClosedPayload } from '../types';
import { BidError, placeBid } from '../services/auctionService';

export interface SocketContext {
  io: SocketIOServer;
  close: () => Promise<void>;
}

export async function setupSocketIO(
  httpServer: HttpServer,
  kafkaProducer: Producer
): Promise<SocketContext> {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  const pubClient = createRedisClient('socket-pub');
  const subClient = createRedisClient('socket-sub');
  const closedSubClient = createRedisClient('closed-sub');

  await Promise.all([
    pubClient.ping(),
    subClient.ping(),
    closedSubClient.ping(),
  ]);

  io.adapter(createAdapter(pubClient, subClient));

  // Subscribe to worker-published auction_closed events on Redis Pub/Sub
  // Use io.local.emit so each app-node delivers exactly once to its directly connected sockets
  await closedSubClient.subscribe(AUCTION_CLOSED_CHANNEL);
  closedSubClient.on('message', (channel, message) => {
    if (channel !== AUCTION_CLOSED_CHANNEL) return;
    try {
      const payload: AuctionClosedPayload = JSON.parse(message);
      console.log(
        `[${config.nodeName}] Forwarding auction_closed for ${payload.auctionId} (winner=${payload.winnerId || 'none'}, closedBy=${payload.closedByWorker})`
      );
      io.local.emit('auction_closed', payload);
    } catch (err) {
      console.error('[Socket] Failed to parse auction_closed message:', err);
    }
  });

  io.on('connection', (socket) => {
    console.log(`[${config.nodeName}] Client connected: ${socket.id}`);

    // Immediately inform client which backend node holds this WebSocket connection
    socket.emit('connected_node', {
      nodeName: config.nodeName,
      serverTime: Date.now(),
    });

    socket.on('join_auction', (auctionId: string) => {
      if (typeof auctionId === 'string' && auctionId.trim()) {
        socket.join(`auction:${auctionId.trim()}`);
      }
    });

    socket.on('leave_auction', (auctionId: string) => {
      if (typeof auctionId === 'string' && auctionId.trim()) {
        socket.leave(`auction:${auctionId.trim()}`);
      }
    });

    socket.on(
      'place_bid',
      async (
        data: { auctionId: string; userId: string; amount: number; bidId?: string },
        ack?: (response: Record<string, unknown>) => void
      ) => {
        try {
          const bid = await placeBid(data, kafkaProducer, io);
          if (typeof ack === 'function') {
            ack({ ok: true, bid, handledByNode: config.nodeName });
          }
        } catch (err) {
          if (typeof ack === 'function') {
            if (err instanceof BidError) {
              ack({
                ok: false,
                error: err.code,
                message: err.message,
                meta: err.meta,
                handledByNode: config.nodeName,
              });
            } else {
              ack({
                ok: false,
                error: 'INTERNAL_ERROR',
                message: 'Lỗi hệ thống khi đặt giá',
                handledByNode: config.nodeName,
              });
            }
          }
        }
      }
    );

    socket.on('disconnect', (reason) => {
      console.log(
        `[${config.nodeName}] Client disconnected: ${socket.id} (${reason})`
      );
    });
  });

  return {
    io,
    close: async () => {
      await closedSubClient.unsubscribe(AUCTION_CLOSED_CHANNEL);
      await Promise.all([
        closedSubClient.quit(),
        pubClient.quit(),
        subClient.quit(),
      ]);
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}
