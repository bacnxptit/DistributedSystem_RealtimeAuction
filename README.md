# Distributed Real-Time Auction System

Hệ thống đấu giá trực tuyến thời gian thực phân tán (mô phỏng lõi eBay), giải quyết bài toán Hotspot Traffic, Atomicity, Event Ordering, Idempotency, Multi-node Real-time Fan-out và Fault-Tolerant Distributed Closing.

## Kiến trúc cụm Docker Compose
- **Nginx (`auction-nginx`, port `80`)**: Reverse Proxy & Load Balancer (`least_conn` + WebSocket upgrade) cân bằng tải tới 3 App Nodes và phục vụ giao diện React.
- **3 Stateless App Nodes (`app-node-1`, `app-node-2`, `app-node-3`)**: Node.js 20 + TypeScript + Express + Socket.IO (`@socket.io/redis-adapter`), không lưu trạng thái giá trong RAM.
- **2 Parallel Workers (`worker-1`, `worker-2`)**: Chung Kafka Consumer Group `auction-persisters` (ghi PostgreSQL bất đồng bộ đảm bảo Idempotency) + Distributed Auction Closer quét phiên hết hạn mỗi 1s bằng Redis Lock.
- **Redis 7 (`auction-redis`)**: Thực thi nguyên tử `place_bid.lua` (kèm Anti-Sniping +15s) và `close_auction.lua`, Pub/Sub fan-out và Distributed Lock.
- **Apache Kafka KRaft (`auction-kafka`)**: Không cần ZooKeeper, topic `bid-events` 3 partitions phân vùng theo key `auctionId`.
- **PostgreSQL 16 (`auction-postgres`)**: Lưu trữ bền vững bảng `auctions` và `bids`.
- **Frontend (`auction-frontend`, port `5173` & qua Nginx port `80`)**: React + Vite + TypeScript + Tailwind CSS.

## Khởi chạy hệ thống

```bash
docker compose up --build -d
```

Truy cập giao diện tại: **http://localhost** (hoặc http://localhost:5173)

## Kiểm thử & Demo Hệ thống phân tán

### 1. Chạy Stress Test (100 bots / 500 lượt đặt giá song song trong 5 giây)
```bash
node loadtest/stress_test.js
```

### 2. Kiểm chứng chịu lỗi App Node (WebSocket & API Failover)
1. Mở giao diện tại `http://localhost`, quan sát tên node đang kết nối ở góc trên bên phải (ví dụ: `WS: app-node-1`).
2. Tắt đột ngột node đó:
   ```bash
   docker stop app-node-1
   ```
3. Quan sát giao diện tự động kết nối lại sang `app-node-2` hoặc `app-node-3` mà không mất dữ liệu phiên đấu giá. Khởi động lại bằng:
   ```bash
   docker start app-node-1
   ```

### 3. Kiểm chứng chịu lỗi Worker (Distributed Auction Closer)
1. Tắt `worker-1`:
   ```bash
   docker stop worker-1
   ```
2. Nhấn nút **"+ Phiên 60s"** trên thanh công cụ, đặt vài lượt giá và chờ hết giờ.
3. `worker-2` sẽ tự động giành khóa phân tán `lock:close:<auctionId>`, chốt phiên và phát sự kiện `auction_closed` tới mọi client. Khởi động lại bằng:
   ```bash
   docker start worker-1
   ```
