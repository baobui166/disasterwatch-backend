# DisasterWatch — Deploy lên VPS

Hướng dẫn đưa cả hệ thống lên một máy chủ Linux, có https, bằng `docker-compose.prod.yml`. Cách chạy trên máy để phát triển nằm ở [DEVELOPMENT.md](DEVELOPMENT.md).

```text
Trình duyệt ──https──► Caddy :443 ──► nginx (frontend) ──► backend ──► MongoDB Atlas
```

- **Caddy** tự xin và gia hạn chứng chỉ https từ Let's Encrypt. Nó là thành phần duy nhất mở cổng ra ngoài (80 và 443).
- **nginx** trong container frontend phục vụ trang, và chuyển `/api`, `/socket.io`, `/health` sang backend. Trang và API vì thế chung một địa chỉ, nên cookie đăng nhập (`SameSite=strict`) vẫn hoạt động.
- **Backend** chạy liên tục: đồng bộ USGS và GDACS chạy theo lịch, và Socket.IO giữ kết nối realtime.
- **Database** là MongoDB Atlas. Server không chạy MongoDB.

## Cần chuẩn bị

| Thứ cần có | Ghi chú |
| --- | --- |
| VPS Linux | Ubuntu 24.04, 2 vCPU, **từ 2 GB RAM**, vì `vite build` chạy ngay trên máy. Máy 1 GB thì phải thêm swap (bước 2). Có IP công khai, đăng nhập được bằng SSH. |
| Tài khoản MongoDB Atlas | Gói M0 miễn phí. |
| Địa chỉ trang | Chưa có tên miền thì dùng `sslip.io` (bước 4). Có tên miền thì tạo bản ghi A trỏ về IP của VPS. |
| Key ArcGIS | Chưa cần cho bản chạy thử. Phải có trước khi mở cho người ngoài (bước 9). |

## 1. Tạo database trên MongoDB Atlas

1. Vào [cloud.mongodb.com](https://cloud.mongodb.com) và tạo cluster **M0**. Chọn nhà cung cấp AWS, vùng **Singapore (ap-southeast-1)** để gần server.
2. **Database Access:** tạo một user riêng cho app, quyền *Read and write to any database*. Mật khẩu nên chỉ gồm chữ và số, để không phải mã hoá ký tự đặc biệt trong URI.
3. **Network Access:** thêm IP của VPS. Đừng mở `0.0.0.0/0`.
4. **Connect → Drivers:** chép chuỗi kết nối, rồi thêm tên database `disasterwatch` vào trước dấu `?`:

   ```text
   mongodb+srv://<user>:<password>@<cluster>.mongodb.net/disasterwatch?retryWrites=true&w=majority
   ```

Cluster Atlas nào cũng sẵn là replica set, nên transaction của API chạy được ngay. Gói M0 không có backup tự động (xem bước 10).

## 2. Chuẩn bị VPS

SSH vào máy rồi chạy:

```bash
sudo apt update && sudo apt upgrade -y

# Tường lửa: chỉ SSH, http và https (443/udp cho HTTP/3).
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# Docker Engine và Compose, bằng script chính thức của Docker.
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # rồi đăng xuất và SSH vào lại
```

Docker tự mở các cổng mà container công bố, không đi qua `ufw`. Trong `docker-compose.prod.yml` chỉ Caddy công bố cổng (80 và 443), nên backend và nginx không lộ ra ngoài.

Máy chỉ có 1 GB RAM thì thêm 2 GB swap trước khi build:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. Lấy code

Hai repo nằm cạnh nhau, với đúng tên `backend` và `frontend`, vì compose build giao diện từ `../frontend`:

```bash
mkdir ~/disasterwatch && cd ~/disasterwatch
git clone https://github.com/baobui166/disasterwatch-backend.git backend
git clone https://github.com/baobui166/disasterwatch-frontend.git frontend
```

## 4. Cấu hình `.env`

```bash
cd ~/disasterwatch/backend
cp .env.example .env
nano .env
```

Sửa hoặc thêm ba dòng sau. Compose tự đặt `NODE_ENV`, `PORT`, `ALLOWED_ORIGINS` và `TRUST_PROXY`, nên các dòng đó trong file không có tác dụng.

| Biến | Giá trị |
| --- | --- |
| `MONGODB_URI` | Chuỗi kết nối Atlas ở bước 1. |
| `PASSWORD_PEPPER` | Một pepper **mới** cho server: `openssl rand -hex 32`. Cất nó ở nơi an toàn. Mất pepper thì mọi tài khoản không đăng nhập được nữa. |
| `APP_ORIGIN` | Địa chỉ https của trang, không có `/` ở cuối. |

`APP_ORIGIN` khi chưa có tên miền: [sslip.io](https://sslip.io) trỏ một tên về chính IP nằm trong tên đó. Với IP `203.0.113.7`:

```text
APP_ORIGIN=https://203-0-113-7.sslip.io
```

Có tên miền thì dùng nó, ví dụ `APP_ORIGIN=https://disasterwatch.id.vn`. Bản ghi A của tên miền phải trỏ về IP của VPS **trước** khi chạy bước 5, vì Let's Encrypt kiểm tra tên miền qua cổng 80.

## 5. Chạy

```bash
cd ~/disasterwatch/backend
docker compose -f docker-compose.prod.yml up --build -d --wait
```

Lần đầu mất vài phút để build. Khi lệnh xong, mở `APP_ORIGIN` trên trình duyệt: trang phải có ổ khoá https, và bản đồ hiện các sự kiện thiên tai sau lần đồng bộ đầu tiên.

Gõ đi gõ lại `-f docker-compose.prod.yml` thì dễ quên. Có thể đặt một lần cho phiên SSH:

```bash
export COMPOSE_FILE=docker-compose.prod.yml   # thêm vào ~/.bashrc để giữ lâu dài
```

Các lệnh bên dưới viết như thể đã đặt biến này.

## 6. Tạo tài khoản admin

Đăng ký một tài khoản trên trang như người dùng bình thường, rồi cấp quyền admin:

```bash
docker compose exec backend node dist/scripts/make-admin.js <email>
```

Đăng xuất rồi đăng nhập lại để thấy trang admin.

## 7. Theo dõi server

Tạo một monitor HTTP(s) miễn phí, ví dụ trên [UptimeRobot](https://uptimerobot.com), gọi `<APP_ORIGIN>/health` mỗi 5 phút. Đường dẫn này đi qua Caddy, nginx rồi tới backend: monitor báo lỗi khi bất kỳ phần nào sập.

| Việc | Lệnh (trong `~/disasterwatch/backend`) |
| --- | --- |
| Trạng thái các container | `docker compose ps` |
| Log backend (đồng bộ, lỗi API) | `docker compose logs -f backend` |
| Log Caddy (chứng chỉ https) | `docker compose logs -f caddy` |
| Khởi động lại | `docker compose restart` |
| Tắt | `docker compose down` |

Log của mỗi container giữ tối đa 30 MB. Các container tự chạy lại sau khi server khởi động lại (`restart: unless-stopped`).

## 8. Cập nhật bản mới

```bash
cd ~/disasterwatch
git -C backend pull && git -C frontend pull
cd backend && docker compose up --build -d --wait
```

Trong lúc build, bản cũ vẫn chạy. Gián đoạn chỉ vài giây khi container được thay.

## 9. Bản đồ nền có key (trước khi mở cho người ngoài)

Bản đồ Esri công khai dùng khi phát triển chỉ đủ cho bản chạy thử. Trước khi mở cho người ngoài:

1. Tạo tài khoản [ArcGIS Location Platform](https://location.arcgis.com). Gói miễn phí có 2 triệu tile mỗi tháng.
2. Tạo API key có quyền basemap. Giới hạn key theo referrer là `APP_ORIGIN`, vì key nằm trong mã của trang và ai cũng đọc được.
3. Điền URL tile Light Gray Canvas có key vào `.env`:

   ```text
   VITE_BASEMAP_URL=<URL lớp nền, kèm key>
   VITE_BASEMAP_LABELS_URL=<URL lớp nhãn, kèm key>
   ```

4. Build lại frontend (`docker compose up --build -d --wait`). Sau đó phóng tới Hoàng Sa và Trường Sa để kiểm tra nhãn: bản đồ không được ghi tên nước khác cho hai quần đảo này.

## 10. Sao lưu

Gói M0 của Atlas không có backup tự động. Thỉnh thoảng hãy chép database về máy:

```bash
docker run --rm mongo:7 mongodump --uri "<MONGODB_URI>" --archive > disasterwatch-$(date +%F).archive
```

Khôi phục bằng `mongorestore --uri "<MONGODB_URI>" --archive < <file>`. Mật khẩu chỉ dùng được với đúng `PASSWORD_PEPPER` lúc tạo, nên giữ pepper cùng với bản sao lưu. Khi có dữ liệu thật, hãy chuyển sang gói Atlas có backup.

## Dữ liệu mẫu (tuỳ chọn)

Có thể nạp 60 tài khoản, 9 đội và khoảng 500 yêu cầu mẫu, để người xem thử thấy bảng điều phối có dữ liệu. Tài khoản mẫu không đăng nhập được. Lệnh này chỉ thêm, thay hoặc xoá dữ liệu mẫu, không đụng dữ liệu khác:

```bash
docker compose exec -e NODE_ENV=development backend node dist/scripts/seed-demo.js           # nạp
docker compose exec -e NODE_ENV=development backend node dist/scripts/seed-demo.js --reset   # xoá
```

## Khi có lỗi

| Hiện tượng | Nguyên nhân hay gặp |
| --- | --- |
| Trình duyệt báo lỗi chứng chỉ, log Caddy có `challenge failed` | Cổng 80 hoặc 443 bị chặn (`ufw`, hoặc tường lửa của nhà cung cấp VPS), hoặc tên miền chưa trỏ về IP của VPS. Sửa xong thì `docker compose restart caddy`. |
| Log Caddy báo `rateLimited` | Let's Encrypt giới hạn số chứng chỉ cho một tên. Chờ theo thời gian trong log, hoặc dùng tên miền riêng. |
| `up` dừng ở backend `unhealthy` | Xem `docker compose logs backend`. Thường là backend không kết nối được Atlas: IP của VPS chưa có trong Network Access, hoặc sai user, mật khẩu trong `MONGODB_URI`. |
| Đăng nhập xong vẫn bị đăng xuất, hoặc API báo lỗi CORS | `APP_ORIGIN` không khớp đúng địa chỉ trên thanh địa chỉ (http so với https, thừa `/` ở cuối, sai tên). Sửa `.env`, rồi `docker compose up -d --wait`. |
| Build dừng giữa chừng, log có `Killed` | Thiếu RAM khi `vite build`: thêm swap (bước 2). |
