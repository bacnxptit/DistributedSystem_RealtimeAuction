# Kịch Bản Demo Chi Tiết — Hệ Thống Đấu Giá Biển Số Ô Tô Phân Tán

Tài liệu hướng dẫn từng bước thao tác thực tế (tổng thời gian **~7–8 phút**) để chứng minh trực quan câu hỏi trọng tâm: **"Hệ thống phân tán ở đâu? Phân tán chỗ nào?"**

---

## Phần 0: Chuẩn bị trước khi trình bày (1 phút)

### 1. Kiểm tra toàn bộ cụm Docker đang chạy
Mở PowerShell tại thư mục dự án và chạy:
```powershell
docker compose ps
```
> **Chỉ cho giảng viên thấy:** Cụm gồm **12 container** đang chạy độc lập trên mạng nội bộ `auction-net`:
> - `auction-nginx` (Load Balancer cổng 80)
> - `app-node-1`, `app-node-2`, `app-node-3` (3 server backend stateless)
> - `worker-1`, `worker-2` (2 worker xử lý nền song song)
> - `auction-redis` + `auction-redis-ui` (Redis 7 & giao diện RedisInsight)
> - `auction-kafka` + `auction-kafka-ui` (Kafka KRaft 3 partitions & giao diện Kafka UI)
> - `auction-postgres` (PostgreSQL 16) + `auction-frontend` (React UI)

### 2. Mở sẵn 4 tab trình duyệt
- **Tab 1 & Tab 2** (đặt song song 2 nửa màn hình): **http://localhost**
- **Tab 3 (RedisInsight):** **http://localhost:5540** (chọn sẵn kết nối `Auction Redis` → mục **Browser**)
- **Tab 4 (Kafka UI):** **http://localhost:8080** (chọn `auction-kafka` → **Topics → `bid-events`**)

---

## Kịch bản 1: Phân tán tầng ứng dụng, Đồng bộ đa Node & Chịu lỗi App Node (~2.5 phút)

### 1.1. Phân tán ở đâu?
- Thay vì 1 server duy nhất, tầng ứng dụng chạy **3 App Node độc lập** (`app-node-1`, `app-node-2`, `app-node-3`), hoàn toàn **stateless** (không lưu giá trong RAM của Node.js).
- **Nginx (`least_conn`)** chia tải HTTP và WebSocket sang 3 node.
- **`@socket.io/redis-adapter`** đồng bộ sự kiện thời gian thực qua Redis Pub/Sub giữa 3 node với độ trễ < 200ms.

### 1.2. Các bước thao tác chi tiết
1. **Đổi tên tài khoản ở 2 tab:**
   - Ở chân thanh taskbar bên trái của **Tab 1**, bấm **đổi tên** → nhập `nguoi-mua-A` → **lưu**.
   - Ở chân thanh taskbar bên trái của **Tab 2**, bấm **đổi tên** → nhập `nguoi-mua-B` → **lưu**.
2. **Chỉ vào tên Node WebSocket ở chân taskbar 2 tab:**
   - Tab 1 hiển thị ví dụ `WebSocket: app-node-1`, Tab 2 hiển thị `WebSocket: app-node-2` (hoặc `app-node-3`). *(Nếu 2 tab vô tình cùng 1 node, bấm F5 ở Tab 2 để Nginx chia sang node khác).*
3. **Mở cùng một phòng biển số & bắt đầu đấu giá:**
   - Cả 2 tab cùng vào **Kho biển số ô tô**, bấm **Mở phòng** biển số `30K-888.88` (đang ở trạng thái **Chờ bắt đầu**).
   - Ở Tab 1, chỉnh thời gian thành **`60 giây`** → bấm **Bắt đầu đấu giá ngay**.
   - **Quan sát:** Cả 2 tab lập tức cùng chuyển sang trạng thái **Đang đấu giá** và đồng hồ chạy đồng bộ.
4. **Đặt giá qua lại giữa 2 node:**
   - Từ **Tab 1** (`nguoi-mua-A`), bấm đặt nhanh **`+5.000.000 ₫`**, sau đó bấm tiếp **`+5.000.000 ₫`** một lần nữa (1 người có thể tự nâng giá nhiều lần).
   - Từ **Tab 2** (`nguoi-mua-B`), bấm đặt nhanh **`+10.000.000 ₫`**.
   - **Quan sát:** Giá nhảy tức thì ở cả 2 tab; cột **Node** trong bảng **Lịch sử đặt giá** hiển thị xen kẽ `[app-node-1]`, `[app-node-2]`, `[app-node-3]`.
5. **Giả lập sập đột ngột 1 App Node (Failover):**
   - Xem tên node mà **Tab 1** đang giữ kết nối WebSocket (giả sử là `app-node-1`), chạy lệnh tắt đột ngột:
     ```powershell
     docker stop app-node-1
     ```
   - **Quan sát trong 2–3 giây:**
     - Ở góc dưới bên trái Tab 1, dòng `WebSocket` chuyển từ đỏ (`mất kết nối`) sang xanh và tự nối sang **`app-node-2`** hoặc **`app-node-3`**.
     - Khung **Nhật ký hệ thống** bên dưới ghi rõ: `Chuyển kết nối từ app-node-1 sang app-node-2`.
   - Tiếp tục bấm đặt giá ngay trên Tab 1 lúc `app-node-1` đang tắt → **đặt giá vẫn thành công bình thường, không mất dữ liệu phiên**.
6. **Khởi động lại node sau khi chứng minh xong:**
   ```powershell
   docker start app-node-1
   ```

### 1.3. Lời dẫn gợi ý khi thuyết trình
> *"Ở kịch bản 1, Tab 1 và Tab 2 đang kết nối vào 2 server độc lập là `app-node-1` và `app-node-2`, nhưng khi Tab 1 đặt giá thì Tab 2 nhận ngay lập tức nhờ Redis Adapter. Khi em tắt đột ngột `app-node-1`, Nginx tự đẩy request sang node sống và trình duyệt tự nối lại sang `app-node-2` mà không mất bất kỳ lịch sử nào, chứng minh tầng ứng dụng hoàn toàn stateless và có khả năng chịu lỗi."*

---

## Kịch bản 2: Phân tán xử lý đồng thời cao, Kafka Partitioning & Nhất quán 100% (~2.5 phút)

### 2.1. Phân tán ở đâu?
Khi hàng trăm người dùng bấm đặt giá vào **cùng 1 biển số tại cùng 1 mili-giây** qua cả **3 App Node**, hệ thống tách thành 2 tầng:
1. **Tầng nóng (Redis 7 + `place_bid.lua`):** Kiểm tra và cập nhật giá nguyên tử trên RAM cho cả 3 App Node → triệt tiêu hoàn toàn **Race Condition** (không bao giờ ghi đè giá thấp lên giá cao).
2. **Tầng lưu trữ bất đồng bộ (Kafka 3 partitions + 2 Workers → PostgreSQL 16):** App Node đẩy sự kiện vào topic `bid-events` với `key = auctionId` (giữ đúng thứ tự FIFO); `worker-1` và `worker-2` chia partition đọc song song và ghi PostgreSQL bằng `ON CONFLICT (id) DO NOTHING` (đảm bảo **Idempotency**).

### 2.2. Các bước thao tác chi tiết
1. **Bước A — Xem trực tiếp 50 bot tranh giá trên giao diện web (15 giây):**
   - Trên Tab 1, bấm **Mở nhanh biển 60 giây** ở thanh taskbar bên trái → bấm **Bắt đầu đấu giá ngay**.
   - Chạy lệnh PowerShell sau để thả 50 bot (200 lượt đặt giá trong 15 giây) vào đúng phòng đang mở:
     ```powershell
     $id = (Invoke-RestMethod http://localhost/api/auctions).auctions | Where-Object { $_.status -eq 'ACTIVE' } | Select-Object -First 1 -ExpandProperty id
     $env:AUCTION_ID=$id; $env:USERS="50"; $env:TOTAL_BIDS="300"; $env:DURATION_MS="30000"; node loadtest/stress_test.js
     ```
   - **Quan sát trên web:** Giá VND nhấp nháy nhảy liên tục, người dẫn đầu đổi liên tục, cột **Lịch sử đặt giá** đổ về hàng loạt lượt có nhãn màu `[app-node-1]`, `[app-node-2]`, `[app-node-3]`.
2. **Bước B — Chạy Full Stress Test chuẩn (100 bot / 500 lượt / 5 giây):**
   ```powershell
   $env:AUCTION_ID=""; $env:USERS="100"; $env:TOTAL_BIDS="500"; $env:DURATION_MS="5000"; node loadtest/stress_test.js
   ```
   - **Chỉ thẳng 4 dòng kết quả quan trọng trên Terminal:**
     - `Node Distribution`: 500 request chia đều qua cả 3 node (`app-node-1`, `app-node-2`, `app-node-3`).
     - `Latency`: `p50` chỉ khoảng vài chục ms, `Network Errors: 0`.
     - `Monotonicity Check: PASS`: Giá tăng đơn điệu tuyệt đối, **0 lần ghi đè giá thấp lên giá cao**.
     - `100% Consistency: PASS`: `Redis bidCount` khớp **100%** với `PostgreSQL bids rows` và `Redis currentPrice` khớp `PostgreSQL MAX(bid)`.
3. **Bước C — Mở trực quan trên RedisInsight & Kafka UI:**
   - Sang **Tab 3 (RedisInsight — `http://localhost:5540`)** → bấm Refresh → mở 1 key `auction:<id>` để chỉ các trường `currentPrice`, `highestBidderId`, `bidCount`, `version` lưu trong RAM.
   - Sang **Tab 4 (Kafka UI — `http://localhost:8080`)** → **Topics → `bid-events` → Messages** để chỉ rõ toàn bộ lượt đặt giá của cùng 1 `auctionId` đều nằm trên **cùng 1 Partition** theo đúng thứ tự, và mục **Consumers → `auction-persisters`** có `Lag = 0`.

### 2.3. Lời dẫn gợi ý khi thuyết trình
> *"Khi 100 bot bắn 500 request vào cùng một biển số trong 5 giây, tải được Nginx chia đều cho cả 3 App Node. Nhờ Redis Lua Script chạy nguyên tử, không hề có lỗi ghi đè giá thấp lên giá cao. App Node không chờ ghi đĩa mà đẩy ngay sự kiện vào Kafka phân vùng theo `auctionId`, sau đó `worker-1` và `worker-2` ghi bất đồng bộ xuống PostgreSQL và kết quả đối chiếu giữa Redis với PostgreSQL khớp 100%."*

---

## Kịch bản 3: Phân tán tác vụ chốt phiên & Chịu lỗi Worker bằng Distributed Lock (~2 phút)

### 3.1. Phân tán ở đâu?
- Tác vụ quét phiên hết giờ chạy song song trên **2 Worker độc lập** (`worker-1` và `worker-2`) để tránh **Single Point of Failure**.
- Để 2 Worker không chốt trùng cùng 1 biển số, hệ thống dùng **Redis Distributed Lock**: `SET lock:close:<auctionId> <token> NX PX 10000` kết hợp `close_auction.lua`.
- Worker giành được khóa sẽ đổi trạng thái sang `CLOSED`, lưu người trúng vào PostgreSQL và phát sự kiện `auction_closed` qua Redis Pub/Sub tới cả 3 App Node (`io.local.emit` để mỗi client nhận đúng 1 lần).

### 3.2. Các bước thao tác chi tiết
1. **Giả lập sập `worker-1` trước thời điểm kết thúc phiên:**
   ```powershell
   docker stop worker-1
   ```
   - *(Tùy chọn)* Mở **Tab 4 (Kafka UI → Consumers → `auction-persisters`)** để chỉ thấy Consumer Group đã tự động rebalance toàn bộ 3 partition sang `worker-2`.
2. **Tạo và chạy một phòng đấu giá ngắn 15 giây trên web:**
   - Trên **Tab 1**, bấm **Mở nhanh biển 60 giây** ở thanh taskbar bên trái.
   - Trong phòng vừa mở, bấm nút chọn nhanh **`15 giây`** → bấm **Bắt đầu đấu giá ngay**.
   - Đặt 1–2 lượt giá (kể cả khi đồng hồ còn dưới 10 giây — chỉ rõ đồng hồ chạy thẳng về `00:00` không tự gia hạn).
3. **Chờ đồng hồ về `00:00` và quan sát kết quả:**
   - Ngay khi hết giờ, giao diện tự động hiện khung **Phiên đã kết thúc**, tên người trúng đấu giá, giá trúng bằng VND và dòng **`chốt bởi worker-2`**.
4. **Mở log `worker-2` xác nhận và bật lại `worker-1`:**
   ```powershell
   docker compose logs --tail=8 worker-2
   docker start worker-1
   ```
   - **Chỉ vào dòng log:** `[worker-2] Closed auction ... | winner=... | finalPrice=... | bids=...`

### 3.3. Lời dẫn gợi ý khi thuyết trình
> *"Ở kịch bản cuối, em tắt đột ngột `worker-1` trước khi phiên kết thúc. Nhờ cơ chế Distributed Lock trên Redis và Kafka Consumer Group, `worker-2` tự động tiếp quản cả việc ghi lịch sử đặt giá lẫn chốt phiên đúng thời điểm 00:00 mà không bị gián đoạn hay chốt trùng. Kết quả chốt phiên được `worker-2` lưu vào PostgreSQL và phát sóng qua Redis Pub/Sub tới tất cả App Node."*

---

## Phụ lục: 5 câu hỏi vấn đáp thường gặp & Gợi ý trả lời nhanh

| Câu hỏi của giảng viên | Trả lời ngắn gọn, trúng ý |
|---|---|
| **1. Tại sao cần phân tán cho bài toán này?** | Đấu giá biển số đẹp có *Hotspot Traffic* (hàng trăm người cùng ghi 1 bản ghi giá trong 1ms). 1 server đơn sẽ nghẽn khóa DB, dễ Race Condition và là điểm lỗi đơn (SPOF). |
| **2. Tại sao cần cả Redis lẫn Kafka?** | **Redis** đảm bảo tốc độ RAM, tính nguyên tử (Lua), khóa phân tán và đồng bộ WebSocket tức thì; **Kafka** lưu hàng đợi bền vững trên đĩa theo thứ tự để không mất lịch sử giao dịch khi worker sập hay DB chậm. |
| **3. Làm sao chống ghi trùng vào PostgreSQL khi Kafka giao tin At-least-once?** | Mỗi lượt đặt giá có `bidId` (UUID) làm khóa chính, Worker ghi bằng `INSERT INTO bids ... ON CONFLICT (id) DO NOTHING` và chỉ `commitOffsets` sau khi transaction PostgreSQL đã `COMMIT`. |
| **4. Nếu Worker giữ khóa `lock:close:<id>` bị treo/sập giữa chừng thì sao?** | Khóa có `TTL = 10s` (`PX 10000`) nên tự giải phóng để Worker khác tiếp quản; khi xong Worker xóa khóa bằng Lua script kiểm tra đúng token của mình để không xóa nhầm khóa của Worker khác. |
| **5. Làm sao tránh gửi trùng sự kiện `auction_closed` khi 3 App Node cùng nghe Redis Pub/Sub?** | Khi nhận `auction:closed` từ Worker, mỗi App Node dùng `io.local.emit()` (chỉ gửi cho socket gắn trực tiếp trên node đó) thay vì `io.emit()` qua Redis Adapter. |
