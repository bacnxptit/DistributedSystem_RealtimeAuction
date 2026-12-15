# Kiến Trúc Hệ Thống Đấu Giá Biển Số Ô Tô Phân Tán

## 1. Kiến trúc tổng thể (10 Docker Containers trên mạng `auction-net`)

```mermaid
flowchart TB
    subgraph Clients["Tầng Người Dùng & Bot Giả Lập"]
        U1["Trình duyệt A (WebSocket + REST)"]
        U2["Trình duyệt B (WebSocket + REST)"]
        BOT["100+ Stress Test Bots"]
    end

    subgraph Edge["Tầng Cổng Vào & Cân Bằng Tải"]
        NGX["Nginx Reverse Proxy (Port 80)\nleast_conn + WebSocket Upgrade"]
        FE["Frontend Container\nReact + Vite + Tailwind (SPA)"]
    end

    subgraph AppCluster["Tầng Ứng Dụng Stateless (Mở rộng ngang)"]
        A1["app-node-1\nExpress + Socket.IO"]
        A2["app-node-2\nExpress + Socket.IO"]
        A3["app-node-3\nExpress + Socket.IO"]
    end

    subgraph Coord["Tầng Điều Phối Thời Gian Thực & Hàng Đợi"]
        REDIS["Redis 7\n- Hash auction:{id} (Hot State)\n- Lua: place_bid.lua & close_auction.lua\n- ZSET auctions:expiring\n- Distributed Lock lock:close:{id}\n- Pub/Sub & Socket.IO Redis Adapter"]
        KAFKA["Apache Kafka (KRaft)\nTopic: bid-events\n3 Partitions (key = auctionId)"]
    end

    subgraph Workers["Tầng Worker Xử Lý Nền Song Song"]
        W1["worker-1\nConsumer Group: auction-persisters\n+ Auction Closer (1s)"]
        W2["worker-2\nConsumer Group: auction-persisters\n+ Auction Closer (1s)"]
    end

    subgraph DB["Tầng Lưu Trữ Bền Vững"]
        PG["PostgreSQL 16\nBảng auctions & bids\n(Idempotent ON CONFLICT DO NOTHING)"]
    end

    U1 --> NGX
    U2 --> NGX
    BOT --> NGX

    NGX -->|"Static UI (/)"| FE
    NGX -->|"/api/* & /socket.io/*"| A1
    NGX -->|"/api/* & /socket.io/*"| A2
    NGX -->|"/api/* & /socket.io/*"| A3

    A1 <-->|"Lua Script & Pub/Sub"| REDIS
    A2 <-->|"Lua Script & Pub/Sub"| REDIS
    A3 <-->|"Lua Script & Pub/Sub"| REDIS

    A1 -->|"Produce bid-events"| KAFKA
    A2 -->|"Produce bid-events"| KAFKA
    A3 -->|"Produce bid-events"| KAFKA

    A1 -.->|"Đọc danh sách / Tạo & Bắt đầu phiên"| PG
    A2 -.->|"Đọc danh sách / Tạo & Bắt đầu phiên"| PG
    A3 -.->|"Đọc danh sách / Tạo & Bắt đầu phiên"| PG

    KAFKA -->|"Partition 0..2"| W1
    KAFKA -->|"Partition 0..2"| W2

    W1 <-->|"ZRANGEBYSCORE + Lock + Pub/Sub"| REDIS
    W2 <-->|"ZRANGEBYSCORE + Lock + Pub/Sub"| REDIS

    W1 -->|"Transaction + Commit Offset"| PG
    W2 -->|"Transaction + Commit Offset"| PG
```

---

## 2. Luồng Đặt Giá Nguyên Tử & Lưu Trữ Bất Đồng Bộ

```mermaid
sequenceDiagram
    autonumber
    participant C1 as Client A (nối app-node-1)
    participant NGX as Nginx (least_conn)
    participant N1 as app-node-1
    participant R as Redis 7 (Lua + Pub/Sub)
    participant N2 as app-node-2
    participant C2 as Client B (nối app-node-2)
    participant K as Kafka (bid-events, 3P)
    participant W as worker-1 / worker-2
    participant PG as PostgreSQL 16

    C1->>NGX: POST /api/auctions/:id/bids (userId, amount, bidId)
    NGX->>N1: Định tuyến request
    N1->>R: EVAL place_bid.lua (kiểm tra ACTIVE, endTime, giá >= min)
    R-->>N1: OK (currentPrice, bidCount, version)

    par Fan-out thời gian thực (< 200ms)
        N1->>R: Socket.IO Redis Adapter publish bid_updated
        R-->>N2: Chuyển tiếp sự kiện bid_updated
        N1-->>C1: Emit bid_updated (kèm [app-node-1])
        N2-->>C2: Emit bid_updated (kèm [app-node-1])
    and Lưu trữ bất đồng bộ đúng thứ tự
        N1->>K: Produce message (key = auctionId)
        N1-->>C1: HTTP 200 OK
    end

    K->>W: Consume theo đúng Partition của auctionId
    W->>PG: BEGIN -> INSERT bids ON CONFLICT DO NOTHING -> UPDATE auctions -> COMMIT
    PG-->>W: COMMIT OK
    W->>K: Commit Kafka Offset (chỉ sau khi ghi DB thành công)
```

---

## 3. Luồng Chốt Phiên Phân Tán Chịu Lỗi (Distributed Closing)

```mermaid
sequenceDiagram
    autonumber
    participant W1 as worker-1
    participant W2 as worker-2
    participant R as Redis 7
    participant PG as PostgreSQL 16
    participant Nodes as app-node-1 / 2 / 3
    participant Clients as Tất cả trình duyệt

    loop Mỗi 1 giây (chạy song song trên cả 2 worker)
        W1->>R: ZRANGEBYSCORE auctions:expiring -inf now
        W2->>R: ZRANGEBYSCORE auctions:expiring -inf now
    end

    W1->>R: SET lock:close:{id} worker-1 NX PX 10000
    W2->>R: SET lock:close:{id} worker-2 NX PX 10000
    R-->>W1: OK (Giành được khóa phân tán)
    R-->>W2: nil (Bỏ qua, không chốt trùng)

    W1->>R: EVAL close_auction.lua (status = CLOSED, ZREM expiring)
    R-->>W1: OK (winnerId, finalPrice, bidCount)
    W1->>PG: UPDATE auctions SET status='CLOSED', winner_id=...
    W1->>R: PUBLISH auction:closed (winnerId, finalPrice, closedByWorker)
    R-->>Nodes: Nhận thông điệp auction:closed
    Nodes-->>Clients: io.local.emit("auction_closed") (mỗi client nhận đúng 1 lần)
    W1->>R: Giải phóng khóa lock:close:{id}
```
