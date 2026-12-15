# Kịch Bản Demo Hệ Thống Đấu Giá Biển Số Ô Tô Phân Tán

Tài liệu này gồm **3 kịch bản demo trọng tâm** (tổng thời gian ~6 phút) nhằm chứng minh trực tiếp câu hỏi: **"Hệ thống phân tán ở đâu? Phân tán chỗ nào?"**

---

## Chuẩn bị trước khi trình bày

1. Kiểm tra toàn bộ **10 container** đều đang chạy ổn định:
   ```powershell
   docker compose ps
   ```
2. Mở sẵn **2 tab trình duyệt** (đặt song song 2 bên màn hình) cùng truy cập: **http://localhost**

---

## Kịch bản 1: Phân tán tầng ứng dụng & Chịu lỗi App Node

### Phân tán ở đâu?
- Backend không chạy 1 server đơn lẻ mà chạy **3 App Node độc lập** (`app-node-1`, `app-node-2`, `app-node-3`) hoàn toàn **stateless** (không lưu trạng thái giá trong RAM).
- **Nginx (`least_conn`)** cân bằng tải HTTP & WebSocket qua 3 node.
- **Redis Pub/Sub (`@socket.io/redis-adapter`)** đồng bộ sự kiện thời gian thực giữa các node với độ trễ < 200ms.

### Các bước thực hiện (~2 phút)
1. Ở **Tab 1** và **Tab 2**, mở cùng một phòng biển số (ví dụ `30K-888.88`), chỉnh thời gian trong phòng thành **`60 giây`** rồi bấm **Bắt đầu đấu giá ngay**.
2. Chỉ vào mục **WebSocket** ở góc dưới bên trái thanh taskbar của 2 tab: Tab 1 kết nối tới `app-node-1`, Tab 2 kết nối tới `app-node-2` (hoặc `app-node-3`).
3. Đổi tên tài khoản ở 2 tab (ví dụ `nguoi-mua-A` và `nguoi-mua-B`) rồi đặt giá qua lại giữa 2 tab.
4. Giả lập sập đột ngột 1 App Node đang phục vụ:
   ```powershell
   docker stop app-node-1
   ```
5. Quan sát trên giao diện, tiếp tục bấm đặt giá khi `app-node-1` đang tắt, sau đó bật lại:
   ```powershell
   docker start app-node-1
   ```

### Bằng chứng cần chỉ ra
- Tab 1 và Tab 2 nối tới **2 server khác nhau** nhưng giá và trạng thái phòng cập nhật tức thì như nhau.
- Cột **Node** trong bảng **Lịch sử đặt giá** hiển thị xen kẽ `[app-node-1]`, `[app-node-2]`, `[app-node-3]`.
- Khi `app-node-1` bị tắt, mục **WebSocket** và **Nhật ký hệ thống** tự động chuyển sang `app-node-2`/`app-node-3`, đặt giá tiếp bình thường và **không mất dữ liệu phiên**.

---

## Kịch bản 2: Phân tán xử lý đồng thời cao & Ghi dữ liệu bất đồng bộ

### Phân tán ở đâu?
Khi hàng trăm người dùng bắn request đồng thời vào **cùng 1 biển số qua cả 3 App Node tại cùng 1 mili-giây**, hệ thống tách thành 2 tầng:
1. **Tầng xử lý nóng (Redis Lua Script — `place_bid.lua`):** Thực thi kiểm tra và cập nhật giá nguyên tử cho cả 3 App Node, loại bỏ hoàn toàn **Race Condition** (không bao giờ ghi đè giá thấp lên giá cao).
2. **Tầng lưu trữ bất đồng bộ (Apache Kafka 3 partitions + 2 Workers):** App Node đẩy sự kiện vào topic `bid-events` phân vùng theo key `auctionId` (đảm bảo thứ tự sự kiện); `worker-1` và `worker-2` cùng Consumer Group `auction-persisters` chia partition đọc song song và ghi PostgreSQL có kiểm soát trùng lặp (**Idempotency** bằng `ON CONFLICT (id) DO NOTHING`).

### Các bước thực hiện (~2 phút)
1. Chạy stress test **100 bot gửi 500 lượt đặt giá song song trong 5 giây**:
   ```powershell
   $env:AUCTION_ID=""; $env:USERS="100"; $env:TOTAL_BIDS="500"; $env:DURATION_MS="5000"; node loadtest/stress_test.js
   ```
2. *(Tùy chọn — xem trực tiếp bot tranh giá trên web trong 15 giây):* Mở 1 phòng đang `ACTIVE` rồi chạy:
   ```powershell
   $id = (Invoke-RestMethod http://localhost/api/auctions).auctions | Where-Object { $_.status -eq 'ACTIVE' } | Select-Object -First 1 -ExpandProperty id
   $env:AUCTION_ID=$id; $env:USERS="50"; $env:TOTAL_BIDS="200"; $env:DURATION_MS="15000"; node loadtest/stress_test.js
   ```
3. Xem log 2 worker ghi dữ liệu từ Kafka:
   ```powershell
   docker compose logs --tail=12 worker-1 worker-2
   ```

### Bằng chứng cần chỉ ra
- `Node Distribution`: 500 request được phân bổ đều qua cả 3 node (`app-node-1`, `app-node-2`, `app-node-3`).
- `Monotonicity Check: PASS`: Giá tăng đơn điệu tuyệt đối, **0 lỗi ghi đè giá thấp lên giá cao**.
- `100% Consistency: PASS`: Số lượt đặt giá hợp lệ trong **Redis (`bidCount`) khớp 100% với PostgreSQL (`COUNT(*) FROM bids`)**.
- Trong log worker, toàn bộ lượt đặt giá của cùng 1 `auctionId` đi vào cùng 1 Kafka `partition` theo đúng thứ tự.

---

## Kịch bản 3: Phân tán tác vụ chốt phiên & Khóa phân tán chống chốt trùng

### Phân tán ở đâu?
- Tác vụ quét phiên hết giờ không chạy trên 1 tiến trình duy nhất (tránh **Single Point of Failure**) mà chạy song song trên **2 Worker độc lập** (`worker-1`, `worker-2`).
- Để 2 worker không chốt trùng cùng 1 biển số, hệ thống sử dụng **Redis Distributed Lock** (`SET lock:close:<auctionId> <token> NX PX 10000`) kết hợp `close_auction.lua`.
- Worker giành được khóa sẽ chốt phiên, cập nhật PostgreSQL và phát sự kiện `auction_closed` qua **Redis Pub/Sub** tới cả 3 App Node để thông báo cho mọi trình duyệt.

### Các bước thực hiện (~1.5 phút)
1. Giả lập sập `worker-1` trước thời điểm kết thúc phiên:
   ```powershell
   docker stop worker-1
   ```
2. Trên giao diện web, bấm **Mở nhanh biển 60 giây** ở thanh taskbar bên trái → trong phòng chỉnh thời gian xuống **`15 giây`** → bấm **Bắt đầu đấu giá ngay**.
3. Đặt 1–2 lượt giá và chờ đồng hồ chạy thẳng từ `10s` về `00:00`.
4. Kiểm tra log `worker-2` rồi bật lại `worker-1`:
   ```powershell
   docker compose logs --tail=6 worker-2
   docker start worker-1
   ```

### Bằng chứng cần chỉ ra
- Dù `worker-1` đã bị tắt, `worker-2` vẫn tự động giành khóa phân tán và chốt phiên chính xác khi đồng hồ về `00:00`.
- Trên giao diện hiện rõ khung **Phiên đã kết thúc**, tên người trúng, giá chốt cuối và dòng **`chốt bởi worker-2`**.
- Log hiển thị `[worker-2] Closed auction ... | winner=... | finalPrice=...`.

---

## Tóm tắt nhanh khi vấn đáp

> **Hệ thống phân tán trên 4 lớp:**
> 1. **3 App Node stateless** cân bằng tải qua Nginx (`least_conn`) và đồng bộ WebSocket đa node qua `@socket.io/redis-adapter`.
> 2. **Redis Lua Script & Distributed Lock** điều phối đồng thời nguyên tử và chống chốt phiên trùng giữa nhiều node.
> 3. **Apache Kafka (KRaft, 3 partitions)** phân vùng sự kiện theo `auctionId` đảm bảo thứ tự và tách biệt luồng ghi nặng.
> 4. **2 Worker chạy song song** vừa tiêu thụ Kafka ghi PostgreSQL đảm bảo idempotency, vừa tự động tiếp quản chốt phiên khi một worker gặp sự cố.
