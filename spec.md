ĐẶC TẢ HỆ THỐNG ĐẤU GIÁ TRỰC TUYẾN PHÂN TÁN (DISTRIBUTED REAL-TIME AUCTION)
PHẦN 1: MÔ TẢ BÀI TOÁN & YÊU CẦU PHÂN TÁN
1.1. Bối cảnh bài toán
Xây dựng hệ thống đấu giá trực tuyến thời gian thực (mô phỏng lõi của eBay) cho phép hàng trăm đến hàng nghìn người dùng cùng tham gia trả giá cho nhiều phiên đấu giá đồng thời. Thách thức lớn nhất xảy ra ở 10 giây cuối cùng (Hotspot Traffic) khi lưu lượng yêu cầu đổ dồn vào cùng một sản phẩm qua nhiều máy chủ khác nhau.

1.2. Các bài toán Hệ thống phân tán cần giải quyết
Kiểm soát đồng thời tốc độ cao (High Concurrency & Atomicity): Ngăn chặn xung đột ghi đè giá (Race Condition) khi nhiều yêu cầu trả giá tới các node máy chủ khác nhau tại cùng một mili-giây. Giá mới hợp lệ phải luôn lớn hơn hoặc bằng giá hiện tại + bước giá tối thiểu.

Thứ tự sự kiện & Tính bất biến (Event Ordering & Idempotency): Mọi lượt trả giá hợp lệ của một phiên đấu giá phải được lưu trữ xuống cơ sở dữ liệu theo đúng thứ tự thời gian và không bị ghi trùng lặp ngay cả khi hệ thống gửi lại thông điệp (At-least-once delivery).

Đồng bộ thời gian thực đa node (Multi-node Real-time Fan-out): Người dùng kết nối WebSocket tới App Node 1 phải thấy ngay lập tức lượt trả giá mới phát sinh từ App Node 2 với độ trễ dưới 200ms.

Chốt phiên phân tán chịu lỗi (Fault-Tolerant Distributed Closing): Khi đồng hồ đếm ngược về 0, hệ thống phải tự động khóa phiên và xác định duy nhất một người thắng cuộc. Nếu một Worker bị sập trước thời điểm chốt, Worker khác phải tự động tiếp quản mà không gây chốt trùng lặp.

Khả năng chịu lỗi & Mở rộng ngang (Fault Tolerance & Horizontal Scalability): Khi tắt đột ngột một App Node, Load Balancer tự động chuyển hướng kết nối sang các node còn sống mà không làm mất dữ liệu phiên đấu giá.

1.3. Yêu cầu chức năng
Quản lý phiên đấu giá: Tạo phiên đấu giá mới (tên sản phẩm, giá khởi điểm, bước giá, thời gian kết thúc), xem danh sách phiên đang diễn ra và đã kết thúc.

Trả giá thời gian thực: Người dùng nhập tên/ID (giả lập đăng nhập nhanh bằng JWT hoặc UserID) và đặt giá. Giao diện hiển thị giá hiện tại, người đang dẫn đầu, đồng hồ đếm ngược, lịch sử trả giá và tên Node Server đang phục vụ kết nối (phục vụ demo phân tán).

Chống đặt giá phút chót (Anti-Sniping): Nếu có lượt trả giá hợp lệ trong 10 giây cuối cùng, tự động gia hạn thời gian kết thúc thêm 15 giây.

Giả lập tải & Gây lỗi (Demo Tools): Có kịch bản chạy hàng trăm bot tranh nhau trả giá đồng thời và hỗ trợ tắt/bật container để kiểm chứng chịu lỗi.

PHẦN 2: BẢN THIẾT KẾ KIẾN TRÚC HỆ THỐNG
2.1. Công nghệ sử dụng (Tech Stack)
Backend (API & WebSocket Nodes): Node.js 20 + TypeScript + Express + Socket.io (@socket.io/redis-adapter).

Worker Service: Node.js 20 + TypeScript (tiêu thụ sự kiện từ Kafka và chạy bộ lập lịch chốt phiên).

Frontend: React + Vite + TypeScript + Tailwind CSS.

Load Balancer / Reverse Proxy: Nginx (hỗ trợ WebSocket upgrade và cân bằng tải giữa các App Nodes).

In-Memory Data Store & Pub/Sub: Redis 7 (Lua Script cho đặt giá nguyên tử, Pub/Sub cho WebSocket đa node, Distributed Lock cho chốt phiên).

Message Broker: Apache Kafka (chế độ KRaft — không cần ZooKeeper để tối ưu tài nguyên Docker).

Persistent Database: PostgreSQL 16.

Hạ tầng triển khai: Docker & Docker Compose.

2.2. Kiến trúc các thành phần
Hệ thống triển khai tối thiểu các container sau trong một mạng Docker nội bộ:

nginx (Port 80): Điểm vào duy nhất, cân bằng tải HTTP/WebSocket tới cụm app-node-1, app-node-2, app-node-3 (dùng thuật toán ip_hash hoặc least_conn).

app-node-1, app-node-2, app-node-3: Các bản sao giống hệt nhau của Backend Service (stateless), gắn biến môi trường NODE_NAME riêng biệt để hiển thị trên UI/Log.

worker-1, worker-2: Hai bản sao của Worker Service chạy song song, cùng thuộc một Kafka Consumer Group (auction-persisters) và cùng chạy vòng lặp kiểm tra chốt phiên có khóa phân tán.

redis: Lưu trạng thái nóng (hot state) của các phiên đấu giá, chạy Lua Script, Pub/Sub và Distributed Lock.

kafka: Hàng đợi tin nhắn lưu trữ bất đồng bộ lịch sử trả giá (Topic: bid-events, 3 partitions, phân vùng theo key auctionId).

postgres: Lưu trữ bền vững danh mục phiên đấu giá, toàn bộ lịch sử đặt giá và kết quả chốt phiên.

frontend (Port 5173 hoặc build tĩnh qua Nginx): Giao diện người dùng và bảng điều khiển giám sát node.

2.3. Thiết kế các luồng xử lý cốt lõi
Luồng 1: Đặt giá nguyên tử (Atomic Bidding Flow)
Client gửi POST /api/auctions/:id/bids (hoặc sự kiện WebSocket place_bid) kèm { userId, amount, bidId }.

Nginx định tuyến request tới một app-node bất kỳ.

app-node gọi Redis Lua Script (place_bid.lua) với các tham số: auctionId, userId, amount, currentTimeMs.

Bên trong Lua Script thực thi nguyên tử (single-threaded):

Kiểm tra status == "ACTIVE" và currentTimeMs < endTime. Nếu sai trả lỗi AUCTION_ENDED.

Kiểm tra amount >= currentPrice + minIncrement. Nếu sai trả lỗi BID_TOO_LOW.

Kiểm tra userId != highestBidderId. Nếu trùng trả lỗi ALREADY_HIGHEST_BIDDER.

Cập nhật currentPrice = amount, highestBidderId = userId, tăng bidCount và version.

Nếu endTime - currentTimeMs <= 10000, gia hạn endTime = endTime + 15000 và cập nhật lại score trong Sorted Set auctions:expiring.

Trả về trạng thái mới nhất của phiên đấu giá.

Nếu Lua Script thành công:

app-node phát sự kiện bid_updated qua Socket.io (tự động lan truyền sang tất cả các app-node khác nhờ @socket.io/redis-adapter).

app-node đẩy thông điệp { bidId, auctionId, userId, amount, timestamp, handledByNode } vào Kafka topic bid-events với key = auctionId.

Trả HTTP 200 OK cho Client.

Luồng 2: Lưu trữ bền vững bất đồng bộ (Async Persistence)
worker-1 và worker-2 đọc sự kiện từ Kafka topic bid-events. Nhờ key = auctionId, mọi lượt trả giá của cùng một sản phẩm luôn đi vào cùng một partition và được xử lý đúng thứ tự.

Worker thực hiện ghi vào PostgreSQL trong một transaction:

INSERT INTO bids (...) ON CONFLICT (id) DO NOTHING (đảm bảo tính lũy đẳng — Idempotency).

UPDATE auctions SET current_price = GREATEST(current_price, $amount), highest_bidder_id = ... WHERE id = $auctionId.

Chỉ commit Kafka offset sau khi ghi PostgreSQL thành công.

Luồng 3: Chốt phiên phân tán chịu lỗi (Distributed Closing)
Cả worker-1 và worker-2 đều chạy tác vụ nền mỗi 1 giây.

Truy vấn Redis: ZRANGEBYSCORE auctions:expiring -inf <currentTimeMs> để lấy danh sách các phiên đã hết giờ.

Với mỗi auctionId, Worker xin khóa phân tán: SET lock:close:<auctionId> <workerId> NX PX 10000.

Chỉ Worker giành được khóa mới thực hiện:

Chạy Lua Script close_auction.lua đổi trạng thái trên Redis từ ACTIVE sang CLOSED và xóa khỏi auctions:expiring.

Cập nhật status = 'CLOSED', winner_id vào PostgreSQL.

Phát thông điệp auction_closed qua Redis Pub/Sub để mọi app-node thông báo tới Client.

Giải phóng khóa (hoặc để khóa tự hết hạn).
2.4. Thiết kế dữ liệuPostgreSQL SchemaBảngCác cột chínhGhi chúauctionsid (UUID PK), title (VARCHAR), description (TEXT), start_price (NUMERIC), min_increment (NUMERIC), current_price (NUMERIC), highest_bidder_id (VARCHAR), status (ENUM: ACTIVE, CLOSED), end_time (TIMESTAMPTZ), created_at (TIMESTAMPTZ)Lưu thông tin gốc và kết quả cuốibidsid (UUID PK), auction_id (UUID FK), user_id (VARCHAR), amount (NUMERIC), handled_by_node (VARCHAR), created_at (TIMESTAMPTZ)Index theo (auction_id, created_at DESC)Redis Key SchemaKey PatternKiểu dữ liệuMục đíchauction:{auctionId}HashLưu status, currentPrice, minIncrement, highestBidderId, endTime, bidCount, versionauctions:expiringSorted Set (ZSET)Member là auctionId, Score là endTime (epoch ms) để Worker quét phiên hết hạnlock:close:{auctionId}String (TTL 10s)Distributed Lock chống chốt phiên trùng lặp giữa các Worker2.5. Đặc tả API & WebSocket EventsREST APIGET /api/health — Trả về { status: "ok", node: process.env.NODE_NAME }.GET /api/auctions — Lấy danh sách phiên đấu giá (đọc trạng thái mới nhất kết hợp từ DB và Redis).POST /api/auctions — Tạo phiên đấu giá mới (ghi DB, nạp Hash và ZSET vào Redis).GET /api/auctions/:id — Chi tiết phiên đấu giá + 20 lượt trả giá gần nhất.POST /api/auctions/:id/bids — Đặt giá mới ({ userId, amount, bidId }).WebSocket Events (Socket.io)Client -> Server: join_auction (auctionId), leave_auction (auctionId).Server -> Client:connected_node: { nodeName } (gửi ngay khi kết nối để hiển thị trên UI).bid_updated: { auctionId, currentPrice, highestBidderId, bidCount, endTime, handledByNode, timestamp }.auction_closed: { auctionId, winnerId, finalPrice, closedByWorker }
PHẦN 3: HƯỚNG DẪN XÂY DỰNG CHO AGENT (ANTIGRAVITY)
3.1. Cấu trúc thư mục dự án
Plaintext
distributed-auction/
├── docker-compose.yml
├── nginx/
│   └── nginx.conf
├── db/
│   └── init.sql
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── config/          # Kết nối Redis, Postgres, Kafka
│       ├── lua/             # place_bid.lua, close_auction.lua
│       ├── api/             # Express routes & controllers
│       ├── socket/          # Socket.io + Redis Adapter setup
│       ├── worker/          # Kafka consumer & Distributed Auction Closer
│       ├── server.ts        # Entrypoint cho app-node
│       └── worker.ts        # Entrypoint cho worker-node
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
│       ├── components/      # AuctionCard, BidRoom, NodeStatusBadge
│       ├── services/        # Axios API & Socket.io client
│       └── App.tsx
└── loadtest/
    └── stress_test.js       # Script giả lập 200+ bot đấu giá đồng thời
3.2. Quy tắc bắt buộc khi triển khai
Không dùng chung trạng thái trong RAM: Mọi app-node phải hoàn toàn stateless; không lưu biến giá hiện tại trong bộ nhớ cục bộ của Node.js.

Tách biệt Entrypoint: backend dùng chung mã nguồn nhưng có 2 lệnh khởi chạy riêng: npm run start:server (cho app-node-*) và npm run start:worker (cho worker-*).

Khởi tạo Kafka tự động: Viết hàm tự động tạo topic bid-events với numPartitions: 3 khi hệ thống khởi động nếu topic chưa tồn tại; cài đặt cơ chế retry kết nối Redis/Kafka/Postgres khi container khởi động lệch thời gian.

Xử lý sạch lỗi đóng kết nối: Bắt tín hiệu SIGTERM để đóng kết nối Kafka Consumer và DB gọn gàng.

Giao diện hỗ trợ Demo: Trên giao diện React, luôn hiển thị thanh trạng thái nhỏ ở góc trên bên phải cho biết:

Tên app-node hiện đang giữ kết nối WebSocket.

Nút tạo nhanh một phiên đấu giá kéo dài 60 giây để test chốt phiên.

Lịch sử trả giá hiển thị kèm nhãn node nào đã xử lý lượt trả giá đó (ví dụ: [app-node-2]).

3.3. Lộ trình thực hiện theo từng giai đoạn (Milestones)
Agent hãy thực hiện tuần tự và tự kiểm tra (verify) sau mỗi giai đoạn:

Giai đoạn 1 — Hạ tầng & Schema: Tạo db/init.sql, nginx/nginx.conf, và docker-compose.yml cấu hình đầy đủ postgres, redis, kafka (KRaft), nginx, 3 app-node, 2 worker, và frontend.

Giai đoạn 2 — Lõi Redis Lua & API Service: Viết place_bid.lua, close_auction.lua, REST API tạo/xem/đặt giá, tích hợp Kafka Producer và Socket.io với @socket.io/redis-adapter.

Giai đoạn 3 — Worker Service: Viết Kafka Consumer ghi lịch sử đặt giá vào PostgreSQL (đảm bảo idempotency) và vòng lặp Distributed Auction Closer dùng Redis Lock.

Giai đoạn 4 — Giao diện React: Xây dựng danh sách phiên đấu giá, phòng đấu giá thời gian thực với đồng hồ đếm ngược đồng bộ theo thời gian server, form đặt giá nhanh (+10, +50, +100) và hiển thị node xử lý.

Giai đoạn 5 — Script Stress Test & Kiểm thử: Viết loadtest/stress_test.js (dùng Node.js thuần hoặc k6) mô phỏng 100 người dùng gửi 500 lượt trả giá song song vào cùng 1 phiên đấu giá trong 5 giây. Xác nhận:

Không xảy ra lỗi ghi đè giá thấp lên giá cao.

Số lượt đặt giá thành công trong Redis khớp 100% với bản ghi trong bảng bids của PostgreSQL sau khi Kafka xử lý xong.

Khi chạy docker stop app-node-1, các client tự động kết nối lại sang app-node-2 hoặc app-node-3 và tiếp tục nhận giá mới bình thường.

Khi chạy docker stop worker-1, worker-2 vẫn tự động chốt phiên đúng giờ và cập nhật người thắng cuộc.