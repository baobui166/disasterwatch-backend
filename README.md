# DisasterWatch

[![CI](https://github.com/baobui166/disasterwatch-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/baobui166/disasterwatch-backend/actions/workflows/ci.yml)

Bản đồ cảnh báo thiên tai và kêu gọi cứu trợ theo thời gian thực cho Việt Nam và Đông Nam Á.

Khi bão, lũ hay động đất xảy ra, thông tin thường nằm rải rác ở nhiều nơi, còn lời kêu cứu thì trôi đi trên mạng xã hội, khó biết ai đã được giúp và ai chưa. DisasterWatch gom hai việc đó về một chỗ.

**Xem thiên tai đang diễn ra.** Ai mở trang cũng thấy ngay bản đồ, không cần tài khoản. Dữ liệu động đất, bão, lũ lụt, cháy rừng, núi lửa và hạn hán được lấy tự động từ USGS và GDACS, tô màu theo mức cảnh báo, và hiện lên bản đồ ngay khi có sự kiện mới, không phải tải lại trang. Mỗi sự kiện ghi rõ nguồn và thời điểm cập nhật.

**Gửi yêu cầu cứu trợ.** Người cần giúp (hoặc người gửi hộ) đăng ký tài khoản, chọn loại hỗ trợ (lương thực, sơ tán, y tế), mức khẩn cấp và vị trí trên bản đồ. Trạng thái yêu cầu được cập nhật trực tiếp: đã xác minh, đội nào đang đến, số điện thoại của đội trưởng. Vị trí công khai được làm lệch vài trăm mét và số điện thoại không lộ ra ngoài, để giữ an toàn cho người gửi.

**Điều phối cứu trợ.** Điều phối viên thấy yêu cầu mới ngay khi nó được gửi, xếp theo mức khẩn cấp và thời gian chờ. Họ gọi xác minh, loại bỏ yêu cầu trùng hoặc sai, rồi giao cho đội cứu trợ gần nhất đang rảnh. Hệ thống tự đề xuất đội dựa trên vùng phủ và loại nhu cầu, và không cho một đội nhận hai việc cùng lúc.

> DisasterWatch chỉ để tham khảo, không thay thế các số khẩn cấp **113** (Công an), **114** (Cứu hoả), **115** (Cấp cứu). Thông tin chính thức xem tại [nchmf.gov.vn](https://nchmf.gov.vn).

<p align="center">
  <img src="docs/images/map-desktop.png" alt="Bản đồ thiên tai trên máy tính" width="77.6%">
  <img src="docs/images/map-mobile.png" alt="Bản đồ thiên tai trên điện thoại" width="21.4%">
</p>

## Tính năng

**Người dân** (không cần đăng nhập để xem):
- Bản đồ động đất, bão, lũ lụt, cháy rừng, núi lửa, hạn hán từ USGS và GDACS, tự cập nhật khi có sự kiện mới.
- Lọc theo loại, mức cảnh báo, khoảng thời gian; danh sách sự kiện gần vị trí của mình.
- Gửi yêu cầu hỗ trợ (lương thực, sơ tán, y tế) kèm vị trí, theo dõi trạng thái realtime, biết đội nào đang đến.
- Số khẩn cấp 113 · 114 · 115 và link NCHMF luôn hiển thị.

**Điều phối viên** (tài khoản admin):
- Hàng chờ yêu cầu theo mức khẩn cấp, trên bản đồ, cập nhật tức thì.
- Xác minh, từ chối (có lý do), giao cho đội cứu trợ gần nhất đang rảnh.
- Quản lý đội cứu trợ, khoá tài khoản spam, trang thống kê.

<p align="center">
  <img src="docs/images/admin-dispatch.png" alt="Bảng điều phối yêu cầu hỗ trợ" width="100%">
</p>

## Kiến trúc

```mermaid
flowchart LR
  browser["Trình duyệt<br/>người dân · điều phối viên"]

  subgraph compose["docker compose"]
    direction TB
    web["frontend<br/>nginx + React"]
    api["backend<br/>Express + Socket.IO"]
    db[("MongoDB<br/>replica set")]
    web -- "/api/v1 · /socket.io" --> api
    api --> db
  end

  subgraph ext["Bên ngoài"]
    direction TB
    usgs["USGS<br/>động đất"]
    gdacs["GDACS<br/>bão, lũ, cháy rừng…"]
    esri["Esri<br/>bản đồ nền"]
  end

  browser -- "trang · API · realtime" --> web
  api -- "đồng bộ theo chu kỳ" --> usgs
  api --> gdacs
  browser -. "ô bản đồ" .-> esri
```

- **Một địa chỉ cho trình duyệt:** nginx phục vụ trang và chuyển `/api` cùng `/socket.io` sang backend, nên cookie đăng nhập (httpOnly, `SameSite=strict`) chạy mà không cần cấu hình CORS.
- **Realtime:** sự kiện thiên tai mới, yêu cầu mới và mọi thay đổi trạng thái được đẩy qua Socket.IO tới đúng người: mọi người (sự kiện), người gửi (yêu cầu của họ), các admin (hàng chờ).
- **Replica set:** MongoDB phải là replica set vì API dùng transaction. Docker dựng sẵn một replica set một node; production dùng MongoDB Atlas.

## Đồng bộ dữ liệu thiên tai

Khi server chạy và đã kết nối được MongoDB, nó tự lấy dữ liệu về theo chu kỳ:

- **USGS:** động đất từ 4.0 độ trở lên.
- **GDACS:** bão, lũ, núi lửa, cháy rừng, hạn hán. Bỏ động đất của GDACS, vì GDACS cũng lấy chúng từ USGS.

Chi tiết cách hoạt động:

- **Phạm vi:** chỉ lấy sự kiện trong vùng Đông Nam Á và Tây Thái Bình Dương (kinh độ 90 → 150, vĩ độ -12 → 30), trong 30 ngày gần nhất. Vùng này đặt trong `src/config/sync.config.ts`.
- **Ghi dữ liệu:** mỗi sự kiện được ghi theo kiểu upsert, nên đồng bộ chạy lặp lại không tạo bản trùng.
- **Vùng ảnh hưởng:** với bão và lũ, server tải thêm vùng ảnh hưởng của GDACS. Bão có 3 vùng gió 60/90/120 km/h, lũ có vùng bị ảnh hưởng.
- **Khi lỗi:** hai nguồn chạy độc lập. Một nguồn lỗi chỉ ghi vào trạng thái của chính nó (xem qua `GET /api/v1/events/meta/last-sync`).
- **Code:** nằm ở `src/services/sync/`. Bộ đồng bộ chỉ được bật trong `server.ts`, nên test không bao giờ gọi USGS hay GDACS.

---

Cài đặt, chạy bằng Docker, biến môi trường, API và test: xem [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Đưa lên VPS có https: [docs/DEPLOY.md](docs/DEPLOY.md).
