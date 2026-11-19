# DisasterWatch — Backend

REST API cho DisasterWatch. Hiện là khung sườn: đăng ký, đăng nhập, phiên làm việc và một route mẫu `GET /api/v1/auth/me`. Nghiệp vụ DisasterWatch sẽ được thêm dần theo từng module. Đặc tả của cả dự án nằm ở `project-spec.md` (thư mục gốc dự án).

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

## Cài đặt và chạy

Cần **Node.js 22.12 trở lên** (khuyên dùng 24 LTS) và **Docker Desktop**.

```bash
npm install
cp .env.example .env   # rồi điền PASSWORD_PEPPER (MONGODB_URI đã trỏ sẵn vào Docker)
npm run db:up          # bật MongoDB trong Docker
npm run dev            # chạy thẳng file .ts (tsx), tự khởi động lại khi sửa code
npm test               # chạy test
npm run typecheck      # kiểm tra kiểu TypeScript, không build
npm run build          # biên dịch src/ ra dist/ (JavaScript)
npm start              # chạy bản đã build: node dist/server.js
```

`npm start` chạy code trong `dist/`, nên phải `npm run build` trước. Production cũng làm như vậy.

### Cơ sở dữ liệu: Docker khi phát triển, Atlas khi lên production

API dùng transaction nên MongoDB phải là replica set. `docker-compose.yml` dựng sẵn một replica set một node (`rs0`), dữ liệu nằm trong volume `disasterwatch_mongo-data` nên tắt container vẫn còn.

| Lệnh | Việc làm |
| --- | --- |
| `npm run db:up` | Bật MongoDB và chờ tới khi ghi được. Lần đầu tự khởi tạo replica set. |
| `npm run db:down` | Tắt container, **giữ** dữ liệu. |
| `npm run db:reset` | Tắt và **xoá hết** dữ liệu, rồi bật lại DB trống. |

DB này chỉ nghe trên `127.0.0.1:27017` và không có mật khẩu, nên chỉ dùng để phát triển. Xem dữ liệu bằng MongoDB Compass với chuỗi `mongodb://localhost:27017/?directConnection=true`.

**Chuyển sang Atlas khi lên production:** không phải sửa code, chỉ đổi biến môi trường trên server production.

1. Tạo cluster trên [MongoDB Atlas](https://cloud.mongodb.com). Cluster Atlas nào cũng sẵn là replica set.
2. *Database Access*: tạo user riêng cho app. *Network Access*: cho phép IP của server.
3. Đặt `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/disasterwatch?retryWrites=true&w=majority` (ký tự đặc biệt trong mật khẩu phải mã hoá, `@` → `%40`), cùng `NODE_ENV=production`.
4. Nếu cần mang dữ liệu từ Docker lên thì dùng `mongodump` / `mongorestore`. Tài khoản, phiên đăng nhập và mật khẩu chỉ dùng được nếu `PASSWORD_PEPPER` giống nhau ở hai nơi.

Lưu ý: gói Atlas miễn phí (M0) không có backup tự động. Khi có dữ liệu thật thì nên dùng gói có backup.

Tạo `PASSWORD_PEPPER`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Đã có người dùng thì **không được đổi** pepper: mọi mật khẩu cũ sẽ không đăng nhập được nữa.

### Biến môi trường

| Biến | Bắt buộc | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `MONGODB_URI` | **có** | | Chuỗi kết nối MongoDB: Docker khi phát triển, Atlas khi lên production (xem phần trên). |
| `PASSWORD_PEPPER` | **có** | | Bí mật trộn vào mọi mật khẩu trước khi băm. Thiếu thì server không khởi động. |
| `PORT` | không | `5500` | Cổng HTTP. |
| `NODE_ENV` | không | | `development` bật log truy vấn Mongoose; `production` giấu chi tiết lỗi 500 và bắt cookie `Secure`. |
| `ALLOWED_ORIGINS` | không | rỗng | Các origin frontend được gọi API, cách nhau bằng dấu phẩy. |
| `ACCESS_TOKEN_EXPIRES_IN` | không | `2h` | Thời hạn access token (định dạng `ms`: `15m`, `2h`, `1d`). |
| `REFRESH_TOKEN_EXPIRES_IN` | không | `1d` | Thời hạn refresh token. |
| `COOKIE_SAMESITE` | không | `strict` | `strict`, `lax` hoặc `none`. Dùng `none` khi frontend và backend khác site. |
| `RATE_LIMIT_OBSERVE` | không | | `true`: chỉ ghi log "sẽ chặn", không chặn thật. |
| `TEST_MONGODB_URI` | không | | Replica set cho test có dùng DB. Không đặt thì các test đó được bỏ qua. |

## API

Mọi route nằm dưới `/api/v1`, trừ `GET /health`.

| Method | Đường dẫn | Cần đăng nhập | Ghi chú |
| --- | --- | --- | --- |
| GET | `/health` | | Trả `{status: "ok"}`. Không ghi log, không tính giới hạn. |
| POST | `/auth/register` | | `{name, email, password, phone?}`. Mật khẩu ≥ 8 ký tự, có chữ thường, chữ hoa, số, ký hiệu, không chứa email. |
| POST | `/auth/login` | | `{email, password, remember?}`. Không có `remember` thì cookie mất khi đóng trình duyệt. |
| POST | `/auth/refresh-token` | | Cần header `x-client-id` và cookie `refreshToken`. Dùng lại refresh token cũ sẽ huỷ cả phiên. |
| POST | `/auth/logout` | có | |
| GET | `/auth/me` | có | Thông tin người dùng hiện tại. |

**Route cần đăng nhập** đòi header `x-client-id: <userId>` cùng access token trong cookie `accessToken` (hoặc `Authorization: Bearer <token>` cho Postman). Token chỉ đi trong cookie httpOnly, body không bao giờ chứa token.

Phản hồi thành công: `{ message, status, metadata }`. Phản hồi lỗi: `{ status, message, code, details }`.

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
7. **Test** đặt cạnh file được test, tên `*.test.ts`, viết bằng Vitest. Test gọi API thì dùng Supertest với `app` (xem `routes/auth.route.test.ts`). Test cần DB thật dùng `src/testing/db.ts` và bỏ qua khi thiếu `TEST_MONGODB_URI`.

## Test

```bash
npm test
```

Test dùng DB thật chạy trên chính MongoDB của Docker. Mỗi lần chạy, test tự tạo một database riêng (`disasterwatch_test_<pid>`) rồi xoá đi, không đụng vào database `disasterwatch`. `npm test` không đọc `.env`, nên phải đặt biến này ngay trên dòng lệnh:

```bash
npm run db:up
TEST_MONGODB_URI="mongodb://localhost:27017/?directConnection=true" npm test
```

**Không bao giờ** trỏ `TEST_MONGODB_URI` vào Atlas.
