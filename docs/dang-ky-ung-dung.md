# Đăng ký ứng dụng Google, TikTok và Facebook

Lấy khóa của những nơi bạn muốn đăng rồi điền vào tab **Cài đặt** của ứng dụng. Ứng dụng mã hóa chúng bằng kho khóa của hệ điều hành. Đừng gửi khóa cho ai, kể cả qua chat.

Tên nút trên trang của các nền tảng có thể hơi khác vì họ hay đổi giao diện.

## Google (YouTube)

1. Mở [Google Cloud Console](https://console.cloud.google.com/) và tạo một project mới.
2. Trong [API Library](https://console.cloud.google.com/apis/library/youtube.googleapis.com), bật **YouTube Data API v3**.
3. Mở [Google Auth Platform](https://console.cloud.google.com/auth/overview), điền tên ứng dụng và email, chọn đối tượng **External**.
4. Vào **Audience**, bấm **Publish app** để chuyển sang **In production**. Nếu để ở Testing, cứ [7 ngày bạn phải đăng nhập lại](https://support.google.com/cloud/answer/15549945?hl=en). Dùng cá nhân thì [không cần gửi xác minh](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
5. Vào **Clients**, bấm **Create client**, chọn loại **Desktop app**.
6. Chép Client ID và Client secret vào phần YouTube trong **Cài đặt**, bấm **Lưu khóa** rồi **Đăng nhập YouTube**.

Khi đăng nhập lần đầu, Google cảnh báo ứng dụng chưa xác minh. Đây là ứng dụng của chính bạn, nên bấm **Advanced** rồi đi tiếp. Tích đủ các ô quyền: một quyền để tải video lên, một quyền để xem tên kênh và kiểm tra video đã công khai chưa. Nhớ chọn đúng kênh muốn đăng.

## TikTok

1. Đăng nhập [TikTok for Developers](https://developers.tiktok.com/), vào **Manage apps** và tạo ứng dụng bằng **Connect an app**.
2. Trên trang ứng dụng, gạt nút cạnh tên sang **Sandbox**, rồi bấm **Create Sandbox**. Làm mọi bước còn lại trong chế độ này, không bấm gửi duyệt.
3. Thêm sản phẩm **Login Kit**, chọn nền tảng **Desktop**, và điền Redirect URI đúng từng ký tự:

   ```
   http://127.0.0.1:3455/callback/
   ```

4. Thêm sản phẩm **Content Posting API**. Ứng dụng cần hai quyền `video.upload` và `user.info.basic`. Không cần bật Direct Post.
5. Bấm **Apply changes**.
6. Trong **Sandbox settings**, mục **Target users**, bấm **Add account** và đăng nhập tài khoản TikTok sẽ dùng để đăng. Có thể mất [đến một giờ](https://developers.tiktok.com/docs/en/add-a-sandbox) mới có hiệu lực.
7. Chép Client key và Client secret của sandbox vào phần TikTok trong **Cài đặt**, bấm **Lưu khóa** rồi **Đăng nhập TikTok**.

TikTok ghi rằng sandbox [không hỗ trợ Content Posting API cho video công khai](https://developers.tiktok.com/docs/en/add-a-sandbox). Lần thử này để biết giới hạn đó có áp dụng cho bản nháp do bạn tự bấm đăng hay không.

## Facebook

Cần có một Trang Facebook mà bạn được quyền đăng bài. API của Facebook [chỉ đăng được lên Trang](https://developers.facebook.com/documentation/video-api/guides/publishing), không đăng được lên trang cá nhân.

1. Mở [Meta for Developers](https://developers.facebook.com/apps/) và tạo ứng dụng với use case **Manage everything on your Page**.
2. Trong phần tùy chỉnh use case, thêm quyền `pages_manage_posts` và `pages_read_engagement`. Các quyền `pages_show_list` và `business_management` [đã có sẵn](https://developers.facebook.com/documentation/pages-api/create-an-app).
3. Vào **Facebook Login for Business** rồi **Settings**. Bật **Embedded Browser OAuth Login** và điền Redirect URI:

   ```
   https://www.facebook.com/connect/login_success.html
   ```

4. Vào **App settings**, mục **Basic**, chép App ID và App secret vào phần Facebook trong **Cài đặt**.
5. Bấm **Đăng nhập Facebook** bằng tài khoản quản lý cả ứng dụng lẫn Trang, rồi chọn Trang muốn đăng.
6. Chuyển ứng dụng sang chế độ **Live**. Ở chế độ Development, bài đăng [chỉ người có vai trò trong ứng dụng thấy](https://developers.facebook.com/documentation/development/build-and-test/app-modes). Để chuyển, Meta yêu cầu [biểu tượng, địa chỉ chính sách riêng tư và cách xóa dữ liệu](https://developers.facebook.com/documentation/development/create-an-app/pages-use-case).

Chỉ bạn dùng với Trang của mình thì theo tài liệu của Meta [không cần kiểm duyệt ứng dụng](https://developers.facebook.com/documentation/development/release). Điều này cần thử với tài khoản thật để biết chắc.

## Khi gặp lỗi

| Thông báo | Cách xử lý |
| --- | --- |
| `redirect_uri_mismatch` hoặc lỗi `redirect_uri` | Google: kiểm tra loại client là Desktop app. TikTok: so lại Redirect URI, kể cả dấu `/` cuối |
| `EADDRINUSE` | Cổng 3455 đang bận. Đóng ứng dụng khác đang dùng cổng này rồi đăng nhập lại |
| `scope_not_authorized` hoặc "chưa cấp quyền" | Kiểm tra sandbox đã có Content Posting API, bấm **Ngắt kết nối** rồi đăng nhập lại |
| `spam_risk_too_many_pending_share` | Đã có 5 bản nháp chờ trong 24 giờ. Ứng dụng tự thử lại mỗi giờ |
| `quotaExceeded` hoặc `uploadLimitExceeded` | Hết lượt tải YouTube trong ngày. Ứng dụng tự thử lại mỗi giờ |

## Dùng script dòng lệnh

Hai lệnh `npm run youtube` và `npm run tiktok` đăng thử một video mà không cần mở ứng dụng. Chúng đọc khóa từ file `.env`: sao chép `.env.example` thành `.env` rồi điền vào.
