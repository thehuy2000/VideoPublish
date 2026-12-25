# Video Publish

Ứng dụng đăng video lên YouTube, TikTok và Trang Facebook, chạy trên Windows, macOS và Linux. Xem [PLAN.md](PLAN.md) để biết toàn bộ kế hoạch.

## Chạy ứng dụng

Cần Node.js 22 trở lên. Trong thư mục này, chạy:

```
npm install
npm start
```

Chưa có khóa API vẫn dùng thử được: vào **Cài đặt**, bật **Chế độ mô phỏng**. Mọi chức năng chạy như thật nhưng không gửi gì lên mạng.

Khi muốn đăng thật, làm theo [docs/dang-ky-ung-dung.md](docs/dang-ky-ung-dung.md), rồi tắt chế độ mô phỏng.

## Cách hoạt động

- **YouTube:** video được tải lên ngay, YouTube tự công khai đúng giờ hẹn, kể cả khi máy tắt.
- **TikTok:** đến giờ, ứng dụng gửi video vào hộp thư TikTok, rồi bạn dán mô tả và bấm đăng trên điện thoại. Máy phải bật và ứng dụng phải đang chạy.
- **Facebook:** video được tải lên ngay, Facebook tự đăng công khai lên Trang đúng giờ hẹn. Hẹn sát giờ (dưới 11 phút) thì ứng dụng phải chạy đến lúc đó. Facebook không cho ứng dụng đăng lên trang cá nhân.
- **Đóng cửa sổ** thì ứng dụng vẫn chạy ở khay hệ thống. Chọn **Thoát hẳn** ở biểu tượng khay để tắt.
- **Lỡ giờ hẹn** vì máy tắt thì ứng dụng hỏi lại, không tự đăng muộn.
- **Mất mạng hoặc tắt giữa chừng** thì YouTube và Facebook tải tiếp phần còn lại, TikTok gửi lại từ đầu.

## Tạo bộ cài

`npm run package` tạo bộ cài cho hệ điều hành đang dùng, trong thư mục `release/`: AppImage và deb trên Linux, exe trên Windows, dmg trên macOS. Bộ cài chưa được ký, nên Windows và macOS sẽ cảnh báo khi mở lần đầu.

## Code

| Thư mục | Nội dung |
| --- | --- |
| `src/core` | Hàng đợi, bộ lập lịch, đăng nhập. Không phụ thuộc Electron |
| `src/platforms` | Kết nối YouTube, TikTok, Facebook và bản mô phỏng |
| `src/app` | Tiến trình chính của Electron |
| `src/ui` | Giao diện React |
| `scripts` | Lệnh build, và hai lệnh đăng thử không cần mở ứng dụng |

`npm test` chạy kiểm thử với máy chủ giả lập, không đụng tới tài khoản thật. `npm run typecheck` kiểm tra kiểu.

`.env` và `.secrets/` chứa khóa và phiên đăng nhập của hai lệnh đăng thử. Cả hai đã nằm trong `.gitignore`, không đưa lên GitHub.
