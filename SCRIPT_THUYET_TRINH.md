# Kịch bản Thuyết trình — Hệ thống Đấu giá Biển số Ô tô Trực tuyến Phân tán

> **Khớp 100% với 12 slide** trong file `Slide_Bao_Cao_He_Thong_Phan_Tan_final.pptx`  
> **Tổng thời lượng dự kiến:** 8–10 phút trình bày slide + 5 phút demo trực tiếp.

---

## SLIDE 1 — Trang bìa (~20 giây)

**Lời nói:**
> "Em xin kính chào quý thầy/cô và các bạn. Hôm nay em xin phép trình bày đề tài bài tập lớn môn Các Hệ Thống Phân Tán với chủ đề: **Xây dựng Hệ thống Đấu giá Biển số Ô tô Trực tuyến Phân tán Thời gian thực**.
>
> Bài trình bày của em gồm 6 phần chính: Vấn đề bài toán đặt ra, Giải pháp phân tán, Kiến trúc hệ thống, Công nghệ sử dụng, Luồng hoạt động và cuối cùng là phần Demo trực tiếp 3 kịch bản thực nghiệm."

---

## SLIDE 2 — 1. Vấn đề bài toán đặt ra (~50 giây)

**Lời nói:**
> "Đầu tiên là bài toán thực tế. Ở các phiên đấu giá biển số đẹp như `30K-888.88` hay `51L-999.99`, giá khởi điểm 40 triệu, bước giá 5 triệu đồng — đặc thù lớn nhất của bài toán này là **Hotspot Traffic**: tức là trong những giây cuối cùng, có hàng trăm người dùng cùng lúc **ghi** vào đúng một phiên đấu giá duy nhất.
>
> Nếu chỉ xây dựng theo mô hình 1 máy chủ truyền thống, hệ thống sẽ vấp ngay 4 vấn đề nghiêm trọng:
> - **Thứ nhất là Race Condition (xung đột ghi đè):** hai người cùng trả giá ở cùng một mili-giây có thể khiến giá thấp ghi đè lên giá cao, hoặc 2 người cùng trúng 1 mức giá.
> - **Thứ hai là nghẽn khóa Database:** ghi trực tiếp hàng trăm lượt mỗi giây vào cùng 1 dòng trên PostgreSQL sẽ gây khóa dòng (Row-level Lock) và treo kết nối.
> - **Thứ ba là đồng bộ đa máy chủ:** khi mở rộng lên nhiều server, người A kết nối Server 1, người B kết nối Server 2 — vì không dùng chung RAM nên không thể thấy giá mới của nhau ngay lập tức.
> - **Thứ tư là điểm lỗi đơn (SPOF) và chốt phiên trùng:** nếu 1 server sập thì cả phiên đấu giá sập theo; còn nếu chạy 2 tiến trình chốt phiên song song mà không có cơ chế khóa thì có thể chốt trùng người thắng."

---

## SLIDE 3 — 2. Giải pháp hệ thống phân tán (~1 phút)

**Lời nói:**
> "Để giải quyết đồng bộ cả 4 vấn đề trên, em thiết kế hệ thống phân tán dựa trên **5 giải pháp cốt lõi**:
> 1. **Cân bằng tải & App Node Stateless:** Chạy 3 App Node độc lập phía sau Nginx, không lưu trạng thái phiên trong RAM của node. Nhờ vậy mở rộng ngang rất dễ và nếu tắt 1 node thì phiên đấu giá vẫn chạy bình thường.
> 2. **Đặt giá nguyên tử bằng Redis Lua Script:** Thay vì khóa bảng trên Database, mọi kiểm tra và cập nhật giá được đóng gói trong file `place_bid.lua` chạy đơn luồng trên RAM của Redis trong đúng 1 vòng gửi-nhận, triệt tiêu hoàn toàn Race Condition với độ trễ chỉ khoảng 17 mili-giây.
> 3. **Đồng bộ đa Node qua Redis Pub/Sub Adapter:** Sử dụng `@socket.io/redis-adapter` để khi một node nhận giá mới, nó tự động lan truyền sang 2 node còn lại, giúp mọi trình duyệt cập nhật dưới 200 mili-giây.
> 4. **Tách luồng ghi bằng Apache Kafka và Idempotency:** Các lượt đặt giá hợp lệ được đẩy bất đồng bộ vào Kafka (3 partitions, chia theo `auctionId` để giữ đúng thứ tự), sau đó 2 Worker đọc ra ghi vào PostgreSQL kèm lệnh `ON CONFLICT DO NOTHING` để chống ghi trùng.
> 5. **Chốt phiên chịu lỗi bằng Distributed Lock:** 2 Worker cùng quét phiên hết giờ mỗi giây và tranh khóa trên Redis (`SET lock:close:<id> NX PX 10000`), đảm bảo chỉ có duy nhất 1 Worker được chốt phiên và nếu 1 Worker sập thì Worker còn lại tự động thay thế."

---

## SLIDE 4 — 3. Kiến trúc hệ thống (~1 phút)

*(Chỉ tay theo sơ đồ kiến trúc từ trên xuống dưới, trái sang phải)*

**Lời nói:**
> "Đây là sơ đồ kiến trúc tổng thể của hệ thống, được đóng gói chạy thực tế trên mạng nội bộ Docker `auction-net`.
>
> Điểm cốt lõi của kiến trúc này là **tách biệt Đường nóng và Đường lạnh**:
> - Ở phía trên, **Nginx** đóng vai trò Load Balancer chia tải HTTP và WebSocket xuống **3 App Node stateless** (`app-node-1`, `app-node-2`, `app-node-3`).
> - **Đường nóng (trên RAM):** Khi người dùng bấm đặt giá, App Node chỉ giao tiếp trực tiếp với **Redis** để chạy Lua Script chốt giá và phát Pub/Sub đồng bộ realtime ra tất cả trình duyệt. Đường này không chạm vào ổ đĩa Database nên cực kỳ nhanh.
> - **Đường lạnh (lưu trữ bền vững):** Ngay sau khi Redis xác nhận hợp lệ, App Node đẩy sự kiện đặt giá vào **Apache Kafka**, rồi **2 Worker** đọc từ Kafka để ghi lịch sử giao dịch xuống **PostgreSQL 16**.
> - Ngoài ra, App Node chỉ đọc/ghi trực tiếp PostgreSQL cho các thao tác quản trị nhẹ như tạo phòng hoặc tải danh sách biển số ban đầu; còn toàn bộ luồng đặt giá cao tải đều đi qua Redis và Kafka."

---

## SLIDE 5 — 4. Công nghệ sử dụng & Giải thích lựa chọn (~50 giây)

**Lời nói:**
> "Về ngăn xếp công nghệ, mỗi thành phần đều được chọn cho một bài toán phân tán cụ thể:
> - **Nginx 1.27:** Cân bằng tải cho 3 App Node, tách riêng Round-Robin cho REST API và `least_conn` cho WebSocket, tự động failover khi một node gặp sự cố.
> - **Node.js 20 + TypeScript + Socket.IO:** Tận dụng cơ chế bất đồng bộ chịu tải hàng nghìn kết nối WebSocket đồng thời trên 3 App Node stateless.
> - **Redis 7:** Vừa chạy Lua Script nguyên tử, vừa làm Redis Adapter cho Socket.IO, vừa quản lý danh sách phiên đang mở (ZSET) và khóa phân tán (Distributed Lock).
> - **Apache Kafka 3.8 chế độ KRaft:** Không cần ZooKeeper, cấu hình 3 partitions theo khóa `auctionId` để giữ đúng thứ tự các lượt trả giá.
> - **PostgreSQL 16:** Lưu trữ bền vững chuẩn ACID với cơ chế `ON CONFLICT DO NOTHING`.
> - **React + Vite + Tailwind và Docker Compose:** Xây dựng giao diện sàn đấu giá biển số ô tô trực quan và triển khai đồng bộ toàn bộ 12 container, tích hợp sẵn RedisInsight và Kafka UI để giám sát."

---

## SLIDE 6 — 4. Công nghệ sử dụng (tiếp): Tại sao cần cả Redis lẫn Kafka? (~50 giây)

**Lời nói:**
> "Một câu hỏi thường gặp trong thiết kế này là: **Tại sao phải dùng cả Redis lẫn Kafka, có bị thừa không?**
>
> Câu trả lời là không, bởi hai công nghệ này bổ trợ cho nhau theo chiến lược **Nhất quán lai 2 tầng**:
> - **Redis** là *'trọng tài tốc độ cao trên RAM'*, đảm bảo **Strong Consistency** — tức là tại mọi thời điểm chỉ có một giá cao nhất duy nhất và cập nhật tức thì dưới 200ms. Tuy nhiên, Redis Pub/Sub có nhược điểm là bắn tin xong thì thôi, nếu Worker đang sập thì tin sẽ bị mất.
> - Ngược lại, **Kafka** là *'băng chuyền lưu trữ bền vững trên đĩa'*, đảm bảo **Ordered Eventual Consistency**. Dù cả 2 Worker có sập, bản tin vẫn nằm an toàn trong Commit Log của Kafka; khi Worker bật lại sẽ đọc bù đủ 100% xuống PostgreSQL.
>
> Tóm lại: **Redis giữ giá đúng và nhanh**, còn **Kafka giữ lịch sử đủ và không mất dữ liệu**."

---

## SLIDE 7 — 5. Luồng hoạt động — Đặt giá nguyên tử & Lưu trữ bất đồng bộ (~45 giây)

*(Chỉ theo 3 bước trên sơ đồ)*

**Lời nói:**
> "Em xin mô tả ngắn gọn luồng xử lý một lượt đặt giá qua 3 bước:
> - **Bước 1 — Kiểm tra và cập nhật giá:** Request từ người dùng qua Nginx vào 1 trong 3 App Node, sau đó gọi `place_bid.lua` trên Redis. Nhờ Redis chạy đơn luồng, bước kiểm tra giá mới ≥ giá hiện tại + bước giá và cập nhật trạng thái diễn ra hoàn toàn nguyên tử, không thể ghi đè.
> - **Bước 2 — Cập nhật tức thì:** App Node phát sự kiện `bid_updated` qua Redis Adapter sang 2 node còn lại, đẩy thẳng xuống mọi trình duyệt đang xem phòng trong dưới 200 mili-giây.
> - **Bước 3 — Lưu trữ an toàn:** Song song đó, App Node gửi sự kiện vào Kafka topic `bid-events`, để 2 Worker đọc và ghi vào PostgreSQL bằng `ON CONFLICT DO NOTHING` nhằm đảm bảo tính lũy đẳng."

---

## SLIDE 8 — 5. Luồng hoạt động (tiếp) — Chốt phiên phân tán chịu lỗi (~45 giây)

*(Chỉ theo 3 bước trên sơ đồ)*

**Lời nói:**
> "Tiếp theo là luồng chốt phiên khi hết thời gian, cũng gồm 3 bước:
> - **Bước 1 — Quét hết giờ và tranh khóa:** Cả `worker-1` và `worker-2` đều quét Redis ZSET mỗi 1 giây. Khi thấy phòng hết giờ, cả hai cùng gọi lệnh `SET lock:close:<id> NX PX 10000` — lệnh này có tính nguyên tử nên chỉ duy nhất **1 Worker giành được khóa**.
> - **Bước 2 — Chốt phiên và lưu Database:** Worker thắng khóa chạy `close_auction.lua` chuyển trạng thái phòng sang `CLOSED`, sau đó cập nhật kết quả và người trúng vào PostgreSQL.
> - **Bước 3 — Thông báo tới mọi trình duyệt:** Worker phát sự kiện qua Redis Pub/Sub để 3 App Node gọi `io.local.emit()`, giúp mỗi trình duyệt nhận đúng 1 thông báo kết thúc mà không bị lặp."

---

## SLIDE 9 — Giao diện thực tế (~30 giây)

**Lời nói:**
> "Đây là giao diện thực tế của sàn Đấu giá Biển số Ô tô em đã xây dựng. Bên trái có thanh taskbar chuyển đổi giữa Kho biển số, Theo dõi cụm và Tạo phòng mới, đồng thời hiển thị số lượng App Node và Worker đang hoạt động theo thời gian thực. Trong mỗi phòng đấu giá, hệ thống hiển thị rõ tên `app-node` đang phục vụ kết nối WebSocket và gắn nhãn từng lượt đặt giá do node nào xử lý để dễ quan sát quá trình phân tán."

---

## SLIDE 10 — 6. Kịch bản Demo thực nghiệm (1 & 2) (~45 giây)

**Lời nói:**
> "Để chứng minh hệ thống thực sự phân tán và chịu lỗi tốt, em chuẩn bị 3 kịch bản demo trực tiếp:
> - **Kịch bản 1 — Thử nghiệm tính chịu lỗi của App Node:** Mở 2 tab trình duyệt kết nối tới 2 node khác nhau, đặt giá qua lại để kiểm tra đồng bộ tức thì, sau đó tắt đột ngột `app-node-1` ngay khi đang đấu giá. Kết quả cần đạt là hệ thống tự chuyển kết nối sang node còn sống và tiếp tục đặt giá bình thường, không mất dữ liệu.
> - **Kịch bản 2 — Thử nghiệm tải cao và chống ghi đè giá:** Chạy script giả lập 100 bot bắn 500 lượt đặt giá song song trong 5 giây, đồng thời kiểm tra trực tiếp trên RedisInsight và Kafka UI. Kết quả cần đạt là tải chia đều 3 node, giá tăng đơn điệu tuyệt đối và số lượt trong Redis khớp 100% với PostgreSQL."

---

## SLIDE 11 — 6. Kịch bản Demo (3) & Kết quả Thực nghiệm (~45 giây)

**Lời nói:**
> "- **Kịch bản 3 — Thử nghiệm tính chịu lỗi của Worker khi chốt phiên:** Tắt đột ngột `worker-1` trước khi phiên kết thúc, mở phòng 15 giây rồi chờ đồng hồ về `00:00`. Kết quả cần đạt là Kafka tự động gán toàn bộ 3 partition cho `worker-2`, và đúng `00:00` thì `worker-2` tự giành khóa chốt đúng người thắng, không bị treo hay chốt trùng.
>
> Ở nửa dưới slide là biểu đồ số liệu thực tế em đã đo được ở Kịch bản 2: 500 lượt chia cực đều cho 3 node (`169 – 167 – 164`), độ trễ trung vị `p50` chỉ **17 mili-giây**, **0 lỗi mạng**, và dữ liệu giữa Redis với PostgreSQL khớp nhau tuyệt đối 100%."

---

## SLIDE 12 — Kết luận (~30 giây)

**Lời nói:**
> "Tổng kết lại, đề tài đã xây dựng hoàn chỉnh hệ thống Đấu giá Biển số Ô tô trực tuyến phân tán chạy thực tế trên cụm Docker Compose, giải quyết trọn vẹn 5 bài toán cốt lõi của môn học và được kiểm chứng bằng thực nghiệm.
>
> Em xin cảm ơn quý thầy/cô và các bạn đã lắng nghe. Sau đây em xin phép chuyển sang phần **Demo trực tiếp 3 kịch bản** trên hệ thống ạ."

---

## PHẦN DEMO TRỰC TIẾP (~5 phút)

### Lời dẫn Kịch bản 1 — Thử nghiệm tính chịu lỗi của App Node
> - *"Đầu tiên em mở 2 tab trình duyệt cùng vào phòng `30K-888.88`. Thầy/cô có thể thấy góc dưới bên trái mỗi tab đang kết nối WebSocket vào các node khác nhau, và khi em đặt giá ở tab này, tab kia nhảy giá gần như tức thì; bảng lịch sử hiển thị các lượt chia đều xen kẽ `[app-node-1]`, `[app-node-2]`, `[app-node-3]`."*
> - *(Chạy lệnh `docker stop app-node-1`)*: *"Bây giờ em giả lập sự cố sập máy chủ bằng cách tắt đột ngột `app-node-1`. Trên thanh trạng thái bên trái, số App Node đang chạy giảm từ 3 xuống 2. Em tiếp tục bấm đặt giá — hệ thống vẫn chạy mượt, tự động chuyển toàn bộ yêu cầu sang `app-node-2` và `app-node-3`, không hề bị mất phiên hay mất giá."*
> - *(Chạy `docker start app-node-1` để khôi phục 3 node trước khi qua Kịch bản 2)*.

### Lời dẫn Kịch bản 2 — Thử nghiệm tải cao & chống ghi đè giá
> - *(Chạy `node loadtest/stress_test.js`)*: *"Tiếp theo em chạy kịch bản 100 bot cạnh tranh gửi 500 lượt đặt giá song song vào cùng một biển số. Thầy/cô thấy trên terminal: 500 lượt được Nginx chia đều qua 3 App Node, độ trễ trung vị chỉ khoảng vài chục mili-giây, kiểm tra tính đơn điệu PASS 100% và đối chiếu số lượt trên Redis bằng chính xác số dòng trong PostgreSQL."*
> - *(Mở nhanh RedisInsight `:5540` và Kafka UI `:8080`)*: *"Trên RedisInsight có thể thấy khóa `auction:{id}` lưu giá cao nhất trên RAM; còn trên Kafka UI, tất cả lượt đặt giá của cùng một biển số đều rơi vào đúng 1 partition nhờ dùng `auctionId` làm partition key, đảm bảo thứ tự FIFO."*

### Lời dẫn Kịch bản 3 — Thử nghiệm tính chịu lỗi của Worker khi chốt phiên
> - *(Chạy `docker stop worker-1`)*: *"Cuối cùng em tắt đột ngột `worker-1`, trên giao diện số Worker đang chạy giảm từ 2 xuống 1. Em bắt đầu một phòng đấu giá 15 giây, đặt thử 1–2 lượt giá rồi chờ đồng hồ đếm ngược về `00:00`."*
> - *(Khi đồng hồ về `00:00`)*: *"Đúng `00:00`, phòng tự động chuyển sang trạng thái ĐÃ KẾT THÚC, hiển thị đúng người trúng đấu giá và trong Nhật ký sự kiện ghi rõ `CLOSE [worker-2]` — chứng tỏ `worker-2` đã tự động tiếp quản cả 3 partition Kafka và giành khóa chốt phiên thành công."*

---

## BỘ CÂU HỎI HỎI ĐÁP (Q&A) HAY GẶP & CÁCH TRẢ LỜI NHANH

1. **Hỏi: Tại sao không ghi thẳng lượt đặt giá xuống PostgreSQL luôn cho đơn giản?**
   > **Trả lời:** Vì khi hàng trăm người cùng ghi vào 1 dòng bảng `auctions`, PostgreSQL phải khóa dòng (Row-level Lock), gây nghẽn cổ chai và tăng độ trễ rất nhanh. Tách sang Redis Lua trên RAM giúp xử lý nguyên tử trong ~17ms, còn Kafka làm bộ đệm để Worker ghi PostgreSQL từ từ mà không mất dữ liệu.

2. **Hỏi: Nếu cả 2 Worker cùng đang chạy (không tắt node nào) thì chúng tranh khóa chốt phiên thế nào?**
   > **Trả lời:** Cả 2 cùng quét Redis mỗi 1 giây và gọi lệnh nguyên tử `SET lock:close:<id> <token> NX PX 10000`. Nhờ cờ `NX` (chỉ tạo nếu chưa tồn tại), chỉ đúng 1 Worker nhận về `OK` và thực hiện chốt phiên; Worker kia nhận `null` nên bỏ qua, đảm bảo tuyệt đối không chốt trùng.

3. **Hỏi: Nếu Worker ghi xong vào PostgreSQL nhưng bị sập ngay trước khi commit offset Kafka thì có bị ghi trùng dòng không?**
   > **Trả lời:** Không ạ. Vì mỗi lượt đặt giá có một `bidId` (UUID) duy nhất sinh từ lúc đặt giá, và câu lệnh SQL của Worker dùng `INSERT INTO bids ... ON CONFLICT (id) DO NOTHING`. Nếu Kafka gửi lại bản tin đó, PostgreSQL sẽ tự động bỏ qua bản ghi trùng (đảm bảo tính lũy đẳng — Idempotency).

4. **Hỏi: Tại sao trong `nginx.conf` lại tách `Round-Robin` cho `/api/` và `least_conn` cho `/socket.io/`?**
   > **Trả lời:** Vì kết nối WebSocket là kết nối giữ lâu dài; nếu dùng chung `least_conn`, node nào đang giữ WebSocket sẽ có số kết nối lớn hơn nên các request REST ngắn hạn sẽ bị dồn sang node khác. Tách riêng giúp WebSocket cân bằng đều theo số kết nối đang mở, còn REST API xoay vòng đều qua cả 3 node.
