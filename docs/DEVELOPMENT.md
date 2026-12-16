# DisasterWatch — Hướng dẫn phát triển

Cách chạy, cấu hình và sửa backend. Giới thiệu dự án nằm ở [README](../README.md).

## Công nghệ

| Mảng | Công cụ |
| --- | --- |
| Runtime | Node.js, TypeScript (`strict`, ES modules), Express 5 |
| Cơ sở dữ liệu | MongoDB với Mongoose 9 (transaction cần replica set) |
| Đăng nhập | jsonwebtoken (RS256), bcrypt + pepper, cookie-parser |
| Kiểm tra dữ liệu vào | zod |
| Bảo mật | helmet, cors, express-rate-limit, lọc toán tử Mongo trong body |
| Log | winston, morgan |
| Test | Vitest + Supertest |

## Chạy bằng Docker

Cần **Docker Desktop** (hoặc Docker Engine có Compose v2).

```bash
mkdir disasterwatch && cd disasterwatch
git clone https://github.com/baobui166/disasterwatch-backend.git backend
git clone https://github.com/baobui166/disasterwatch-frontend.git frontend

cd backend
cp .env.example .env     # điền PASSWORD_PEPPER (cách tạo ở phần Biến môi trường)
docker compose up --build -d --wait
```

Mở **http://localhost:8080**. Hai thư mục phải tên đúng là `backend` và `frontend`, vì compose build giao diện từ `../frontend`.

| Việc | Lệnh (trong `backend/`) |
| --- | --- |
| Cấp quyền admin cho một tài khoản đã đăng ký | `docker compose exec backend node dist/scripts/make-admin.js <email>` |
| Thêm dữ liệu mẫu (60 tài khoản, 9 đội, ~500 yêu cầu) | `docker compose exec -e NODE_ENV=development backend node dist/scripts/seed-demo.js` |
| Xem log | `docker compose logs -f backend` |
| Cập nhật sau khi `git pull` | `docker compose up --build -d --wait` |
| Tắt, giữ dữ liệu | `docker compose down` |
| Tắt và xoá hết dữ liệu | `docker compose down -v` |

Bản Docker chạy ở chế độ production nên cookie có cờ `Secure`: trình duyệt chấp nhận trên `http://localhost` và mọi địa chỉ https, nhưng **không** đăng nhập được qua `http://<IP trong mạng LAN>`. Muốn thử trên điện thoại thì cần https (xem [Đưa lên production](#đưa-lên-production)).

## Phát triển

Cần **Node.js 22.12 trở lên** (khuyên dùng 24 LTS) và Docker Desktop cho MongoDB.

```bash
npm install
cp .env.example .env   # rồi điền PASSWORD_PEPPER (MONGODB_URI đã trỏ sẵn vào Docker)
npm run db:up          # chỉ bật MongoDB trong Docker
npm run dev            # http://localhost:5500, tự khởi động lại khi sửa code
```

Giao diện chạy riêng bằng `npm run dev` trong repo frontend (http://localhost:5173). Bản Docker và bản dev dùng chung database và `PASSWORD_PEPPER`, nên một tài khoản đăng nhập được ở cả hai.

| Lệnh | Việc làm |
| --- | --- |
| `npm run dev` | Chạy thẳng file `.ts` (tsx), tự khởi động lại khi sửa code. |
| `npm test` | Chạy test (xem [Test](#test)). |
| `npm run typecheck` | Kiểm tra kiểu TypeScript, không build. |
| `npm run build` / `npm start` | Biên dịch `src/` ra `dist/`, rồi chạy bản đã build. |
| `npm run db:up` | Bật MongoDB và chờ tới khi ghi được. Lần đầu tự khởi tạo replica set. |
| `npm run db:down` | Tắt các container, **giữ** dữ liệu. |
| `npm run db:reset` | Tắt và **xoá hết** dữ liệu, rồi bật lại DB trống. |
| `npm run make-admin <email>` | Cấp quyền admin. |
| `npm run seed:demo` | Thêm dữ liệu mẫu (tài khoản email đuôi `@demo.disasterwatch.vn`, không đăng nhập được). Chạy lại thì thay dữ liệu mẫu cũ; `-- --reset` chỉ xoá. Không đụng dữ liệu khác, không chạy khi `NODE_ENV=production`. |

DB trong Docker chỉ nghe trên `127.0.0.1:27017` và không có mật khẩu, nên chỉ dùng để phát triển. Xem dữ liệu bằng MongoDB Compass với chuỗi `mongodb://localhost:27017/?directConnection=true`.

## Biến môi trường

| Biến | Bắt buộc | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `MONGODB_URI` | **có** | | Chuỗi kết nối MongoDB. Khi chạy bằng Docker, compose tự đặt. |
| `PASSWORD_PEPPER` | **có** | | Bí mật trộn vào mọi mật khẩu trước khi băm. Thiếu thì server không khởi động. |
| `PORT` | không | `5500` | Cổng HTTP. |
| `NODE_ENV` | không | | `development` bật log truy vấn Mongoose; `production` giấu chi tiết lỗi 500 và bắt cookie `Secure`. |
| `ALLOWED_ORIGINS` | không | rỗng | Các origin frontend được gọi API, cách nhau bằng dấu phẩy. Khi chạy bằng Docker, compose đặt từ `APP_ORIGIN` (mặc định `http://localhost:8080`). |
| `ACCESS_TOKEN_EXPIRES_IN` | không | `2h` | Thời hạn access token (định dạng `ms`: `15m`, `2h`, `1d`). |
| `REFRESH_TOKEN_EXPIRES_IN` | không | `1d` | Thời hạn refresh token. |
| `COOKIE_SAMESITE` | không | `strict` | `strict`, `lax` hoặc `none`. Dùng `none` khi frontend và backend khác site. |
| `TRUST_PROXY` | không | `1` | Số proxy đứng trước server, để giới hạn theo IP đếm đúng IP người dùng. `docker-compose.yml` có 1 (nginx), `docker-compose.prod.yml` đặt 2 (Caddy rồi nginx). |
| `APP_ORIGIN` | khi deploy | | Chỉ compose đọc biến này: nó thành `ALLOWED_ORIGINS`, và Caddy xin chứng chỉ https cho địa chỉ này (xem [DEPLOY.md](DEPLOY.md)). |
| `RATE_LIMIT_OBSERVE` | không | | `true`: chỉ ghi log "sẽ chặn", không chặn thật. |
| `SYNC_ENABLED` | không | `true` | `false` tắt đồng bộ dữ liệu thiên tai (ví dụ khi làm việc không có mạng). |
| `USGS_SYNC_INTERVAL` | không | `2m` | Chu kỳ đồng bộ động đất từ USGS (định dạng `ms`). |
| `GDACS_SYNC_INTERVAL` | không | `10m` | Chu kỳ đồng bộ bão, lũ, núi lửa, cháy rừng, hạn hán từ GDACS. |
| `USGS_MIN_MAGNITUDE` | không | `4` | Độ lớn nhỏ nhất của trận động đất được lưu. |
| `MAX_OPEN_REQUESTS_PER_USER` | không | `5` | Số yêu cầu hỗ trợ đang mở tối đa của một tài khoản. |
| `TEST_MONGODB_URI` | không | | Replica set cho test có dùng DB. `.env.example` đã điền sẵn MongoDB của Docker. Để trống thì các test đó được bỏ qua. |

Tạo `PASSWORD_PEPPER`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Đã có người dùng thì **không được đổi** pepper: mọi mật khẩu cũ sẽ không đăng nhập được nữa.

## Đưa lên production

Hướng dẫn từng bước cho VPS (Caddy lo https, database là MongoDB Atlas): [DEPLOY.md](DEPLOY.md). Những điểm cần nhớ dù deploy theo cách nào:

1. **HTTPS bắt buộc**, vì cookie đăng nhập có cờ `Secure`. Đặt `APP_ORIGIN` (hoặc `ALLOWED_ORIGINS`) đúng địa chỉ https của trang.
2. **MongoDB Atlas:** tạo cluster trên [MongoDB Atlas](https://cloud.mongodb.com) (cluster nào cũng sẵn là replica set). *Database Access*: tạo user riêng cho app. *Network Access*: cho phép IP của server. Rồi đặt `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/disasterwatch?retryWrites=true&w=majority` (ký tự đặc biệt trong mật khẩu phải mã hoá, `@` → `%40`). Gói miễn phí M0 không có backup tự động; khi có dữ liệu thật thì nên dùng gói có backup.
3. **Mang dữ liệu từ Docker lên** bằng `mongodump` / `mongorestore`. Tài khoản, phiên đăng nhập và mật khẩu chỉ dùng được nếu `PASSWORD_PEPPER` giống nhau ở hai nơi.
4. **Bản đồ nền:** đổi sang dịch vụ có key (xem README của frontend), rồi kiểm tra nhãn Hoàng Sa, Trường Sa.

## API

Mọi route nằm dưới `/api/v1`, trừ `GET /health`.

| Method | Đường dẫn | Cần đăng nhập | Ghi chú |
| --- | --- | --- | --- |
| GET | `/health` | | Trả `{status: "ok"}`. Không ghi log, không tính giới hạn. |
| POST | `/auth/register` | | `{name, email, password, phone}`. Mật khẩu ≥ 8 ký tự, có chữ thường, chữ hoa, số, ký hiệu, không chứa email. SĐT bắt buộc, dạng Việt Nam (10 số bắt đầu bằng 0, hoặc +84), lưu thành `0xxxxxxxxx`. Tài khoản tạo trước 14/12/2026 có thể chưa có SĐT; lần gửi yêu cầu hỗ trợ đầu tiên sẽ lưu số vào tài khoản. |
| POST | `/auth/login` | | `{email, password, remember?}`. Không có `remember` thì cookie mất khi đóng trình duyệt. |
| POST | `/auth/refresh-token` | | Cần header `x-client-id` và cookie `refreshToken`. Dùng lại refresh token cũ sẽ huỷ cả phiên. |
| POST | `/auth/logout` | có | |
| GET | `/auth/me` | có | Thông tin người dùng hiện tại. |
| PATCH | `/auth/me` | có | Lưu trang tài khoản: `{ name, phone }`, kèm `currentPassword` và `newPassword` khi đổi mật khẩu (mật khẩu mới theo quy tắc lúc đăng ký). Email không đổi được. Có đổi mật khẩu thì cấp phiên mới cho thiết bị này, các thiết bị khác bị đăng xuất. Lần lưu có mật khẩu: 10 lần lỗi / 15 phút / tài khoản. |
| GET | `/events` | | Sự kiện thiên tai, kèm vùng ảnh hưởng (`zones`). Query: `type` và `alertLevel` (nhiều giá trị cách nhau bằng dấu phẩy), `from`/`to` (ISO, mặc định 7 ngày gần nhất, tối đa 31 ngày), `bbox=minLng,minLat,maxLng,maxLat`. Một sự kiện khớp khi nó **có diễn ra** trong khoảng thời gian đó. Tối đa 500, kèm `truncated`. |
| GET | `/events/:id` | | Một sự kiện. Không có thì 404 `EVENT_NOT_FOUND`. |
| GET | `/events/meta/last-sync` | | Mỗi nguồn (`usgs`, `gdacs`): `lastSuccessAt`, `lastAttemptAt`, `ok` (lần thử gần nhất thành công). |
| POST | `/help-requests` | có | Gửi yêu cầu hỗ trợ: `{category, urgency, description, contactName, contactPhone, location: {lat, lng}}`. Mọi ô bắt buộc. `category`: `food`, `evacuation`, `medical`. `urgency`: `low`, `medium`, `high`. SĐT dạng Việt Nam (10 số bắt đầu bằng 0, hoặc +84), lưu thành `0xxxxxxxxx`. Đã có đủ yêu cầu đang mở thì 409 `OPEN_REQUESTS_LIMIT` kèm `details.limit`. Giới hạn đúng tuyệt đối: hai yêu cầu gửi cùng lúc từ một tài khoản được xử lý lần lượt (đếm và lưu trong một transaction, mở đầu bằng việc khoá tài khoản). Tài khoản chưa có SĐT thì lưu luôn số này vào tài khoản. Trả 201 với `request`. Tuỳ chọn `clientRequestId` (UUID do app tạo) để gửi lại an toàn: gửi lại cùng mã thì trả 200 với yêu cầu đã lưu, không tạo yêu cầu mới và không báo lại cho admin (mỗi tài khoản một yêu cầu cho mỗi mã, đảm bảo bằng unique index). Tuỳ chọn `queuedAt` (ISO): lúc người dùng bấm gửi khi chưa có mạng; chỉ lưu khi đã chờ từ 2 phút đến 7 ngày, ngoài khoảng đó thì bỏ qua. |
| GET | `/help-requests/mine` | có | Yêu cầu của chính mình, mới nhất trước (tối đa 100), kèm `openLimit`. |
| PATCH | `/help-requests/:id/cancel` | có | Huỷ yêu cầu của chính mình khi còn mở (`pending`, `verified`). Trả 200 với `request` đã huỷ. Đã đóng thì 409 `REQUEST_NOT_OPEN` kèm `details.status`; không phải của mình hoặc không có thì 404 `REQUEST_NOT_FOUND`. |
| GET | `/admin/help-requests` | admin | `scope=open` (mặc định): mọi yêu cầu đang mở, mới nhất trước, tối đa 2000 (quá thì bỏ những yêu cầu cũ nhất), kèm `truncated`; không nhận `status`, `category`, `cursor`, `limit`. `scope=closed`: yêu cầu đã đóng, mới nhất trước, lọc thêm `status`, `category`; trang `limit` (≤ 100, mặc định 50) và `cursor` (lấy từ `nextCursor`). |
| GET | `/admin/help-requests/:id` | admin | `request`, `sender` (tên, email, SĐT, `role`, `isBanned`, `counts: {total, open, rejected}`), `actors` (tên theo id, cho lịch sử), `nearby` (yêu cầu đang mở khác trong 300 m, kèm `distanceM`), `teams` (đội đề xuất: `suggestedId`, `options` xếp tốt nhất trước, `none`: `none_in_range` / `all_busy`). |
| PATCH | `/admin/help-requests/:id/status` | admin | `{from, to, teamId?, reason?, duplicateOf?, note?}`. Đi được: `pending` → `verified` / `rejected`, `verified` → `completed` / `rejected`, sai thì 400 `TRANSITION_NOT_ALLOWED`. `teamId` chỉ đi với `verified`; `reason` bắt buộc khi `rejected` (`duplicate`, `unreachable`, `incorrect`, `out_of_area`, `helped_elsewhere`); `duplicateOf` chỉ với `duplicate`; `note` ≤ 500 ký tự, chỉ admin thấy. Yêu cầu không còn ở `from` thì 409 `REQUEST_STATUS_CHANGED` kèm `details.status`. Đội tắt hoặc đang làm một yêu cầu khác thì 409 `TEAM_UNAVAILABLE` kèm `details.reason` (`inactive` / `busy`). |
| PATCH | `/admin/help-requests/:id/assign` | admin | `{teamId}` (`null` là bỏ giao). Chỉ yêu cầu đang mở, không thì 409 `REQUEST_NOT_OPEN`. Đội tắt hoặc đang bận thì 409 `TEAM_UNAVAILABLE`, như trên. |
| GET | `/admin/teams` | admin | Mọi đội, kèm `openCount` (số yêu cầu đang mở đã giao: 0 là rảnh, 1 là đang bận). |
| POST | `/admin/teams` | admin | `{name, leaderPhone, base: {lat, lng}, radiusKm (0,5–200), categories (≥ 1), active?}`. Trả 201 với `team`. |
| PATCH | `/admin/teams/:id` | admin | Các trường như trên, gửi trường nào sửa trường đó. Đội không xoá, chỉ tắt (`active: false`). Không có thì 404 `TEAM_NOT_FOUND`. |
| GET | `/admin/users` | admin | `q` (tìm theo tên hoặc email, không phân biệt hoa thường; số điện thoại tìm được cả một phần và theo cách người ta gõ, như `+84 912`, `0905 111`, `345.678`; ≤ 100 ký tự), `banned` (`true`/`false`), `page` (từ 1), `limit` (1–100, mặc định 50). Trả `users` (`id`, tên, email, SĐT, `role`, `isBanned`, `lastLoginAt`, `createdAt`, `counts: {total, open, rejected}`), `total` (số khớp bộ lọc), `page` và `accounts: {total, banned}` (mọi tài khoản và số đã khoá, không theo bộ lọc). Xếp nhiều yêu cầu bị từ chối nhất trước, rồi mới tạo trước. |
| PATCH | `/admin/users/:id/ban` | admin | `{banned, rejectOpen?: {reason, note?}}`. `rejectOpen` chỉ đi với `banned: true`: từ chối lần lượt mọi yêu cầu đang mở của người đó (lý do như khi từ chối một yêu cầu, `note` ≤ 500 ký tự); yêu cầu nào vừa đổi trạng thái thì để nguyên, yêu cầu gửi tới đúng lúc đang khoá cũng bị từ chối. Mỗi yêu cầu bị từ chối được báo realtime ngay lúc đó. Trả `user` (đọc lại, `counts` mới) và `rejected` (số yêu cầu đã từ chối). Không có người dùng thì 404 `USER_NOT_FOUND`; khoá hoặc mở khoá admin (kể cả chính mình) thì 400 `CANNOT_BAN_ADMIN`. |
| GET | `/admin/stats` | admin | `range`: `24h`, `7d` (mặc định) hoặc `30d`. Tính trên các yêu cầu **gửi** trong khoảng, chia theo giờ hoặc ngày Việt Nam (UTC+7): `24h` là 24 khung giờ, `7d`/`30d` là 7/30 ngày trọn, khung cuối là giờ hay ngày hiện tại. Trả `range`, `bucket` (`hour`/`day`), `from`, `to`, `total`, `previousTotal` (số gửi trong khoảng dài bằng thế ngay trước đó), `byStatus`, `byCategory`, `rejectedByReason` (đủ mọi khoá, thiếu là 0), `medians: {toVerifiedMs, toCompletedMs}` (trung vị gửi → xác minh lần đầu và xác minh → hoàn thành; `null` khi không có gì để tính) và `series` (mỗi khung một phần tử: `start`, `completed`, `closedOther` là từ chối hoặc huỷ, `open`, `medianToVerifiedMs` là `null` khi khung có ít hơn 3 yêu cầu đã xác minh). |

Ba route `/events` trả header `Cache-Control: public, max-age=60`. Chúng chỉ có một mức trần rộng theo IP: 3000 request mỗi 15 phút, quá thì 429. Mức này rộng vì người dùng mạng di động thường dùng chung một IP: một người xem bản đồ gọi khoảng 10–40 request mỗi 15 phút, nên một IP vẫn đủ cho khoảng một trăm người, và chỉ script gọi liên tục mới bị chặn.

**Yêu cầu hỗ trợ:**
- Ai đã đăng nhập cũng gửi được, kể cả gửi hộ người khác (`contactName` là người cần giúp).
- Server lưu vị trí thật và một `publicLocation` lệch ngẫu nhiên 300–500 m. Độ lệch tính một lần lúc tạo rồi giữ cố định, để không ai lấy trung bình nhiều lần xem mà đoán ra vị trí thật.
- Phản hồi cho người gửi không chứa `publicLocation`, `userId`, ghi chú và người thao tác. Có `rejectReason` khi bị từ chối và `team: {name, leaderPhone}` khi đã xác minh và đã giao đội.
- Vòng đời: `pending` → `verified` → `completed`, hoặc `rejected` / `cancelled`. Yêu cầu đang mở là `pending` hoặc `verified`.

**Bảng điều phối** (`/admin/*`, luồng chi tiết ở `docs/admin-dashboard-flow.md` của dự án):
- Mọi route cần đăng nhập và vai trò `admin`, đọc lại từ DB ở mỗi request. Khách nhận 401, người dân 403.
- Đổi trạng thái là một lệnh cập nhật có điều kiện `status = from`, nên hai admin bấm cùng lúc chỉ một người thành công. Mỗi lần đổi ghi `statusHistory {status, by, reason?, note?, at}`.
- **Chọn đội:** các đội đang hoạt động, nhận loại nhu cầu này và có bán kính phủ tới vị trí. Mỗi đội chỉ làm **một yêu cầu một lúc**; yêu cầu đó xong, bị từ chối hay bị huỷ thì đội rảnh lại. Đội rảnh xếp trước, rồi gần hơn. Quy tắc này do chính MongoDB giữ: index duy nhất `one_open_request_per_team` trên `HelpRequests` (theo `teamId`, chỉ tính yêu cầu `pending` hoặc `verified`) từ chối yêu cầu đang mở thứ hai của cùng một đội, nên hai admin giao cùng một đội cùng lúc thì chỉ một người được, người kia nhận 409 `TEAM_UNAVAILABLE` `busy`.
- Gửi tối đa 10 lần/giờ mỗi tài khoản và 30 lần/giờ mỗi IP.
- **Khoá tài khoản:** mọi request đọc lại `isBanned` từ DB nên bị chặn ngay (yêu cầu trợ giúp đã qua bước kiểm tra nhưng lưu sau lúc khoá thì bị thu lại, trả 403); socket đang mở của người đó bị ngắt luôn, kết nối lại thì bị từ chối. Yêu cầu bị từ chối khi khoá được báo tới người gửi và các admin như mọi lần từ chối khác.

**Route cần đăng nhập** đòi header `x-client-id: <userId>` cùng access token trong cookie `accessToken` (hoặc `Authorization: Bearer <token>` cho Postman). Token chỉ đi trong cookie httpOnly, body không bao giờ chứa token.

Phản hồi thành công: `{ message, status, metadata }`. Phản hồi lỗi: `{ status, message, code, details }`.

### Realtime (Socket.IO)

Socket.IO chạy chung cổng với API (`src/realtime/socket.ts`), cùng danh sách `ALLOWED_ORIGINS`.

- **Kết nối:**
  - Khách kết nối không cần gì và chỉ vào room `public`.
  - Người đã đăng nhập gửi `auth: { userId }` (chính là giá trị của `x-client-id`) và cookie `accessToken`. Server kiểm tra phiên giống hệt route cần đăng nhập (`verifySession`), rồi cho vào thêm `user:{id}`; admin vào thêm `admin`.
  - Phiên không hợp lệ (thiếu hoặc sai token, token của người khác, tài khoản bị khoá) thì kết nối bị từ chối với `connect_error` `"unauthorized"`. Client làm mới phiên rồi kết nối lại.
- **Hết hạn token:** server tự ngắt socket đúng lúc access token hết hạn. Client làm mới phiên rồi kết nối lại, nên đổi vai trò hay khoá tài khoản có hiệu lực trên socket chậm nhất sau một vòng đời access token (`ACCESS_TOKEN_EXPIRES_IN`, mặc định 2 giờ).
- **Sự kiện server gửi:**
  - `event:new` và `event:updated` gửi tới room `public`. Mỗi lần đồng bộ gửi một mảng sự kiện, cùng dạng với `GET /events`. Sự kiện đồng bộ lại mà không đổi gì thì không gửi.
  - `request:updated` gửi tới `user:{id}` của người gửi khi yêu cầu của họ đổi trạng thái hoặc đổi đội, cùng dạng với `request` của `GET /help-requests/mine`.
  - `admin:request:new` và `admin:request:updated` gửi tới room `admin`, dạng của API admin (có ghi chú và id người thao tác). Tên riêng để một admin cũng là người gửi không lẫn hai dạng.
  - `admin:team:updated` gửi tới room `admin` khi thêm hoặc sửa đội, cùng dạng với `GET /admin/teams`.

## Cấu trúc thư mục

```
scripts/vitest.mjs        chạy Vitest (sửa lỗi ổ đĩa "c:" viết thường trên Windows, xem chú thích trong file)
src/
  server.ts               điểm vào: nạp .env (phải là import đầu tiên), mở kết nối DB, đăng ký model, chạy HTTP
  app.ts                  middleware chung, gắn /api/v1, bộ xử lý lỗi tập trung
  authentication/         ký và kiểm tra JWT, middleware `authentication`
  config/                 đọc cấu hình đăng nhập từ env
  controllers/            nhận req, gọi service, trả SuccessResponse
  core/                   lớp lỗi, lớp phản hồi, mã lỗi, giới hạn độ dài
  dbs/                    kết nối MongoDB (singleton)
  helper/                 asyncHandler, withTransaction, cookie, kiểm tra ObjectId
  logger/                 logger winston
  middlewares/            validate (zod), sanitize, rate limit
  model/                  schema Mongoose; index.ts đăng ký tất cả
  repositories/           truy vấn DB
  routes/                 khai báo route; index.ts gắn từng nhóm
  services/               nghiệp vụ
  testing/                tiện ích cho test dùng DB thật
  types/                  khai báo thêm cho Express (`req.user`, `req.keyStore`)
  utils/                  mã và câu trạng thái HTTP
  validations/            schema zod cho từng route
dist/                     kết quả `npm run build` (không commit)
```

Luồng một request: `routes → (middleware) → controllers → services → repositories → model`.

**Quy ước:**
- Import nội bộ ghi đuôi `.ts`, ví dụ `import x from "./x.ts"`. Khi build, `tsc` tự đổi thành `.js`.
- Repository và service xuất ra **một object mặc định** (`export default { findById, create }`), và nơi dùng gọi `repo.findById(...)`. Lý do: test cần thay một hàm bằng `vi.spyOn(repo, "findById")`, mà export riêng lẻ của ES module thì không thay được.

## Thêm một module mới

Ví dụ module `report` (báo cáo sự cố):

1. **Model** `src/model/report.model.ts`: schema Mongoose, xuất `export type ReportDoc = InferSchemaType<typeof reportSchema> & { _id: Types.ObjectId }`, rồi thêm `import "./report.model.ts"` vào `src/model/index.ts`.
2. **Repository** `src/repositories/report.repository.ts`: các hàm truy vấn (`findById`, `create`...) dùng `.lean<ReportDoc>().exec()`, xuất `export default { ... }`. Chỉ tầng này chạm vào model.
3. **Service** `src/services/report.service.ts`: nghiệp vụ, xuất `export default { ... }`. Ném lỗi bằng các lớp trong `core/error.response.ts`, ví dụ `throw new NotFoundError("Report not found")`. Lỗi mà client cần phân biệt thì thêm mã vào `core/error.codes.ts` và gắn bằng `.withCode(...)`. Nhiều lần ghi cần đi cùng nhau thì bọc trong `withTransaction`.
4. **Validation** `src/validations/report.validation.ts`: schema zod theo dạng `{ body, params, query }`, kèm `export type CreateReportInput = z.infer<typeof create.body>` để service dùng làm kiểu.
5. **Controller** `src/controllers/report.controller.ts`: lấy dữ liệu từ `req` (`req.user!.userId`, `req.body`, `req.validatedQuery`), gọi service, trả `new OK({...}).send(res)` hoặc `new CREATED({...}).send(res)`.
6. **Route** `src/routes/report.route.ts`: theo mẫu `auth.route.ts`. Gắn `authentication` và `apiUserLimiter` cho từng route cần đăng nhập, không dùng `router.use`, để đường dẫn không tồn tại vẫn trả 404:
   ```ts
   router.post("/", authentication, apiUserLimiter, validate(reportValidation.create), asyncHandler(reportController.create));
   ```
   rồi gắn vào `src/routes/index.ts`: `router.use("/reports", reportRouter);`
7. **Test** đặt cạnh file được test, tên `*.test.ts`, viết bằng Vitest. Test gọi API thì dùng Supertest với `app` (xem `routes/auth.route.test.ts`). Test cần DB thật dùng `src/testing/db.ts`: chạy khi có `TEST_MONGODB_URI` (từ `.env` hoặc dòng lệnh), bỏ qua khi không có.

## Test

```bash
npm test
```

Test dùng DB thật chạy trên chính MongoDB của Docker, nên bật nó trước (`npm run db:up`). Mỗi lần chạy, test tự tạo một database riêng (`disasterwatch_test_<pid>`) rồi xoá đi, không đụng vào database `disasterwatch`.

`npm test` lấy `TEST_MONGODB_URI` từ `.env`, và chỉ lấy đúng biến này: các biến khác trong `.env` (giới hạn, rate limit, pepper) không ảnh hưởng tới test. Biến đặt trên dòng lệnh thì được ưu tiên, kể cả khi để rỗng (`TEST_MONGODB_URI= npm test` bỏ qua các test dùng DB). Nếu Docker chưa chạy, các test này báo lỗi sau vài giây kèm lời nhắc `npm run db:up`, chứ không lặng lẽ bỏ qua. Muốn bỏ qua chúng thì để trống biến này trong `.env`.

**Không bao giờ** trỏ `TEST_MONGODB_URI` vào Atlas.
