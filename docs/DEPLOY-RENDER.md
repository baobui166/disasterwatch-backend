# DisasterWatch — Deploy miễn phí lên Render

Đưa cả hệ thống lên Internet mà không cần mua tên miền hay thuê VPS: một web service miễn phí trên [Render](https://render.com) và database miễn phí trên MongoDB Atlas. Trang có địa chỉ dạng `https://disasterwatch.onrender.com`, có sẵn https. Khi có VPS thì dùng [DEPLOY.md](DEPLOY.md).

```text
Trình duyệt ──https──► Render (proxy) ──► backend: API + Socket.IO + trang đã build ──► MongoDB Atlas
```

Render chạy mỗi service ở một địa chỉ riêng. Cookie đăng nhập (`SameSite=strict`) chỉ được gửi khi trang và API chung một địa chỉ, nên ở đây backend phục vụ luôn trang frontend:

- Tầng cuối của `Dockerfile` (`render`) tải code frontend từ repo `disasterwatch-frontend` trên GitHub, build ra file tĩnh, rồi chép vào image của backend.
- Biến `FRONTEND_DIR` bật phần phục vụ trang trong `src/helper/serveFrontend.ts`. File trong `/assets` được cache 1 năm; `index.html` và service worker thì không cache; mọi trang khác của app trả về `index.html`.
- `docker-compose.yml` và `docker-compose.prod.yml` vẫn build tầng `api` và dùng nginx như cũ.

## Giới hạn của gói miễn phí

| Giới hạn | Ảnh hưởng |
| --- | --- |
| Không ai truy cập trong 15 phút thì service ngủ | Lần mở kế tiếp mất khoảng 1 phút. Khi gửi link cho nhà tuyển dụng nên ghi chú điều này. Kết nối Socket.IO đang mở và có tin nhắn thì vẫn giữ service thức. |
| Đồng bộ thiên tai dừng khi service ngủ | Service thức dậy là đồng bộ chạy ngay một lần, dữ liệu lại mới. |
| 750 giờ chạy mỗi tháng | Đủ cho một service chạy cả tháng. |
| Không có Shell trên Render | Các lệnh như `make-admin` chạy từ máy bạn, trỏ vào Atlas (bước 5). |

Nguồn: [Render: Deploy for Free](https://render.com/docs/free).

## Cần chuẩn bị

- Hai repo `disasterwatch-backend` và `disasterwatch-frontend` trên GitHub ở chế độ **Public**. Bước build tải code frontend mà không đăng nhập GitHub; repo riêng tư sẽ làm build báo lỗi 404.
- Tài khoản GitHub để đăng nhập Render. Không cần thẻ ngân hàng.
- Tài khoản MongoDB Atlas.

## 1. Tạo database trên MongoDB Atlas

1. Vào [cloud.mongodb.com](https://cloud.mongodb.com) và tạo cluster **M0** (miễn phí). Chọn AWS, vùng **Singapore (ap-southeast-1)** để gần server Render.
2. **Database Access:** tạo user riêng cho app, quyền *Read and write to any database*. Dùng mật khẩu dài, chỉ gồm chữ và số để không phải mã hoá ký tự đặc biệt.
3. **Network Access:** thêm `0.0.0.0/0` (cho phép mọi IP). Gói miễn phí của Render không có IP cố định nên không giới hạn theo IP được. Lúc này database chỉ còn được bảo vệ bằng user và mật khẩu, nên mật khẩu phải dài và không dùng lại ở nơi khác.
4. **Connect → Drivers:** chép chuỗi kết nối, thêm tên database `disasterwatch` vào trước dấu `?`:

   ```text
   mongodb+srv://<user>:<mật khẩu>@<cluster>.mongodb.net/disasterwatch?retryWrites=true&w=majority
   ```

## 2. Đưa code lên GitHub

Render build từ nhánh `main` của repo backend, và tải nhánh `main` của repo frontend. Hai nhánh này phải có code mới nhất.

## 3. Tạo service trên Render

1. Đăng nhập [dashboard.render.com](https://dashboard.render.com) bằng GitHub, cho Render quyền đọc repo `disasterwatch-backend`.
2. **New → Blueprint**, chọn repo `disasterwatch-backend`. Render đọc file `render.yaml` và tạo service `disasterwatch`: gói Free, vùng Singapore, build bằng Docker, kiểm tra sống ở `/health`.
3. Render hỏi `MONGODB_URI`: dán chuỗi kết nối ở bước 1.
4. Bấm **Apply**. `PASSWORD_PEPPER` được Render tự sinh một lần. **Không bao giờ đổi giá trị này** sau khi đã có người đăng ký, vì mọi mật khẩu đã lưu đều phụ thuộc vào nó.
5. Lần build đầu mất khoảng 5–10 phút. Xem tiến trình ở tab **Logs**. Xong sẽ thấy dòng `Server is running on port ...` và địa chỉ của service ở đầu trang, ví dụ `https://disasterwatch.onrender.com`. Nếu tên đã có người dùng, Render thêm vài ký tự vào sau.

Muốn dùng bản đồ có key (ArcGIS) thì thêm `VITE_BASEMAP_URL`, `VITE_BASEMAP_LABELS_URL` ở tab **Environment** rồi deploy lại. Render truyền biến môi trường vào lúc build Docker, nên frontend nhận được.

## 4. Kiểm tra

1. Mở `https://<địa chỉ>/health`: phải thấy `{"status":"ok"}`.
2. Mở trang chủ: bản đồ hiện, sau ít phút có sự kiện thiên tai.
3. Đăng ký một tài khoản, gửi thử một yêu cầu cứu trợ.

## 5. Tạo tài khoản admin

Render miễn phí không có Shell, nên chạy script từ máy bạn và trỏ vào Atlas. Đăng ký tài khoản trên trang trước, rồi trong thư mục `backend` (PowerShell):

```powershell
$env:MONGODB_URI = "mongodb+srv://<user>:<mật khẩu>@<cluster>.mongodb.net/disasterwatch?retryWrites=true&w=majority"
npm run make-admin -- email-cua-ban@example.com
```

Biến đặt trong terminal thắng giá trị trong `.env`. Đóng terminal là biến mất, nên lần sau không lỡ chạy vào Atlas.

Muốn trang admin có sẵn dữ liệu mẫu (đội cứu hộ, yêu cầu, thống kê) để demo thì chạy thêm `npm run seed:demo` trong cùng terminal đó. Script chỉ đụng vào dữ liệu mẫu của nó (email đuôi `@demo.disasterwatch.vn`); `npm run seed:demo -- --reset` xoá dữ liệu mẫu đi.

## 6. Kiểm tra rate limit đếm đúng IP

Render thêm IP người dùng vào header `X-Forwarded-For`. Backend đặt `TRUST_PROXY=1` (một proxy đứng trước). Nếu Render thực ra có nhiều proxy hơn, mọi người sẽ dùng chung một bộ đếm, và giới hạn như "30 yêu cầu cứu trợ mỗi giờ cho mỗi IP" sẽ áp cho cả hệ thống. Cách kiểm tra:

1. Trên máy tính, mở `https://<địa chỉ>/api/v1/events/meta/last-sync`, xem header `RateLimit-Remaining` trong DevTools (tab Network). Mở lại vài lần: số giảm dần.
2. Trên điện thoại dùng 4G (khác mạng với máy tính), mở cùng địa chỉ. Số phải bắt đầu lại từ gần 3000, không nối tiếp số của máy tính.
3. Từ máy tính, chạy `curl.exe -si -H "X-Forwarded-For: 1.2.3.4" https://<địa chỉ>/api/v1/events/meta/last-sync`. Số phải nối tiếp số của máy tính. Nếu nó bắt đầu lại từ đầu thì ai cũng tự đổi được IP: giảm `TRUST_PROXY`.

Nếu bước 2 cho số nối tiếp, tăng `TRUST_PROXY` lên `2` ở tab **Environment** rồi thử lại.

## Cập nhật

- **Đổi code backend:** push lên `main`, Render đợi CI trên GitHub chạy xong. CI xanh thì Render tự build và deploy lại; CI đỏ thì Render bỏ qua commit đó, bản đang chạy giữ nguyên (`autoDeployTrigger: checksPass` trong `render.yaml`).
- **Đổi code frontend:** push lên `main` của repo frontend, rồi trên Render bấm **Manual Deploy → Deploy latest commit**. Render không tự biết repo frontend thay đổi. Muốn tự động thì lấy **Deploy Hook** trong **Settings** của service và gọi nó từ GitHub Actions của repo frontend.
- Người đang mở trang sẽ thấy "Có bản mới" và nút Tải lại.

## Xử lý lỗi

| Hiện tượng | Nguyên nhân thường gặp |
| --- | --- |
| Build lỗi ở bước `ADD https://github.com/.../archive/main.tar.gz`, mã 404 | Repo frontend còn riêng tư, hoặc sai tên ở `FRONTEND_REPO` trong `Dockerfile`. |
| Log báo không kết nối được MongoDB | Chưa thêm `0.0.0.0/0` ở Network Access, sai mật khẩu, hoặc thiếu `/disasterwatch` trong chuỗi kết nối. |
| Log báo `Missing required env var PASSWORD_PEPPER` | Service không được tạo từ Blueprint. Thêm biến này ở tab Environment bằng một chuỗi ngẫu nhiên dài. |
| Mở trang thấy chờ rất lâu | Service đang thức dậy sau khi ngủ. Đợi khoảng 1 phút. |
| Đăng nhập xong vẫn bị đá ra | Phải mở đúng địa chỉ `onrender.com` của service. Trang mở từ địa chỉ khác (máy local, VPS) không dùng chung cookie. |
