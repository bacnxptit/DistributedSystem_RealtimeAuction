import { Router, Request, Response } from 'express';
import { Producer } from 'kafkajs';
import { Server as SocketIOServer } from 'socket.io';
import { config } from '../config/env';
import { getClusterStatus } from '../config/redis';
import {
  BidError,
  createAuction,
  getAuctionDetail,
  listAuctions,
  placeBid,
  startAuction,
  updateAuctionDuration,
} from '../services/auctionService';

export function createApiRouter(
  kafkaProducer: Producer,
  io: SocketIOServer
): Router {
  const router = Router();

  // Health check showing which node served the request
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      node: config.nodeName,
      serverTime: Date.now(),
    });
  });

  // Server time endpoint for client countdown synchronization
  router.get('/time', (_req: Request, res: Response) => {
    res.json({
      serverTime: Date.now(),
      node: config.nodeName,
    });
  });

  // Live cluster heartbeat status (active App Nodes & Workers)
  router.get('/cluster/status', async (_req: Request, res: Response) => {
    try {
      const { appNodes, workers } = await getClusterStatus();
      res.json({
        appNodes,
        appNodeCount: appNodes.length,
        workers,
        workerCount: workers.length,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      console.error(`[${config.nodeName}] GET /api/cluster/status error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể lấy trạng thái cụm',
        handledByNode: config.nodeName,
      });
    }
  });

  // List all auctions merged with Redis hot state
  router.get('/auctions', async (_req: Request, res: Response) => {
    try {
      const auctions = await listAuctions();
      res.json({
        auctions,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      console.error(`[${config.nodeName}] GET /api/auctions error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể tải danh sách phiên đấu giá',
        handledByNode: config.nodeName,
      });
    }
  });

  // Create a new auction
  router.post('/auctions', async (req: Request, res: Response) => {
    try {
      const {
        title,
        description,
        startPrice,
        minIncrement,
        durationSeconds,
        endTime,
        autoStart,
      } = req.body || {};

      const auction = await createAuction(
        {
          title,
          description,
          startPrice,
          minIncrement,
          durationSeconds,
          endTime,
          autoStart,
        },
        io
      );

      res.status(201).json({
        auction,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      if (err instanceof BidError) {
        res.status(err.statusCode).json({
          error: err.code,
          message: err.message,
          meta: err.meta,
          handledByNode: config.nodeName,
        });
        return;
      }
      console.error(`[${config.nodeName}] POST /api/auctions error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể tạo phiên đấu giá',
        handledByNode: config.nodeName,
      });
    }
  });

  // Get auction details + recent bid history
  router.get('/auctions/:id', async (req: Request, res: Response) => {
    try {
      const auctionId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const detail = await getAuctionDetail(auctionId);
      if (!detail) {
        res.status(404).json({
          error: 'AUCTION_NOT_FOUND',
          message: 'Không tìm thấy phiên đấu giá',
          handledByNode: config.nodeName,
        });
        return;
      }

      res.json({
        auction: detail.auction,
        bids: detail.bids,
        nodeStats: detail.nodeStats,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      console.error(`[${config.nodeName}] GET /api/auctions/:id error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể tải chi tiết phiên đấu giá',
        handledByNode: config.nodeName,
      });
    }
  });

  // Start a PENDING auction room
  router.post('/auctions/:id/start', async (req: Request, res: Response) => {
    try {
      const auctionId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const { durationSeconds } = req.body || {};
      const auction = await startAuction(
        auctionId,
        durationSeconds !== undefined ? Number(durationSeconds) : undefined,
        io
      );
      res.json({
        auction,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      if (err instanceof BidError) {
        res.status(err.statusCode).json({
          error: err.code,
          message: err.message,
          meta: err.meta,
          handledByNode: config.nodeName,
        });
        return;
      }
      console.error(`[${config.nodeName}] POST /api/auctions/:id/start error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể bắt đầu phiên đấu giá',
        handledByNode: config.nodeName,
      });
    }
  });

  // Update duration of a PENDING or ACTIVE auction room
  router.patch('/auctions/:id/duration', async (req: Request, res: Response) => {
    try {
      const auctionId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const { durationSeconds } = req.body || {};
      const auction = await updateAuctionDuration(
        auctionId,
        Number(durationSeconds),
        io
      );
      res.json({
        auction,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      if (err instanceof BidError) {
        res.status(err.statusCode).json({
          error: err.code,
          message: err.message,
          meta: err.meta,
          handledByNode: config.nodeName,
        });
        return;
      }
      console.error(`[${config.nodeName}] PATCH /api/auctions/:id/duration error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Không thể cập nhật thời gian đấu giá',
        handledByNode: config.nodeName,
      });
    }
  });

  // Place atomic bid via Redis Lua script -> Socket.IO fan-out -> Kafka bid-events
  router.post('/auctions/:id/bids', async (req: Request, res: Response) => {
    try {
      const auctionId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const { userId, amount, bidId } = req.body || {};
      const bid = await placeBid(
        {
          auctionId,
          userId,
          amount,
          bidId,
        },
        kafkaProducer,
        io
      );

      res.status(200).json({
        status: 'ok',
        bid,
        serverTime: Date.now(),
        handledByNode: config.nodeName,
      });
    } catch (err) {
      if (err instanceof BidError) {
        res.status(err.statusCode).json({
          error: err.code,
          message: err.message,
          meta: err.meta,
          serverTime: Date.now(),
          handledByNode: config.nodeName,
        });
        return;
      }
      console.error(`[${config.nodeName}] POST /api/auctions/:id/bids error:`, err);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Lỗi hệ thống khi xử lý lượt trả giá',
        handledByNode: config.nodeName,
      });
    }
  });

  return router;
}
