# Plan phần mềm đăng video đa nền tảng

25 thg 12, 2026 · @Nguyễn Thế Anh Sơn

## Tóm tắt

Phần mềm làm được trên cả Windows, macOS và Linux. YouTube cho tự động hoàn toàn, còn TikTok chỉ cho đăng công khai tự động sau khi ứng dụng qua kiểm duyệt, và họ không duyệt ứng dụng dùng cá nhân.

Đã chốt: làm bản dùng cá nhân trước. YouTube đăng và hẹn giờ tự động. TikTok nhận video dạng bản nháp, bạn bấm đăng trên điện thoại.

Còn một điểm cần chốt: bạn có quen ngôn ngữ lập trình nào không? Plan đang chọn Electron và TypeScript. Nếu bạn mạnh ngôn ngữ khác thì nên xem lại.

## Giới hạn của YouTube và TikTok

|  | YouTube | TikTok |
| --- | --- | --- |
| Đăng công khai qua API | Được, không cần kiểm duyệt [từ 02/11/2026](https://developers.google.com/youtube/v3/revision_history?hl=en) | Chỉ sau kiểm duyệt. Trước đó bài đăng [chỉ mình bạn xem](https://developers.tiktok.com/docs/en/content-sharing-guidelines) |
| Hẹn giờ | Có sẵn qua [`publishAt`](https://developers.google.com/youtube/v3/docs/videos?hl=en), máy tắt vẫn lên | [API không có tham số hẹn giờ](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post), máy phải bật đúng giờ |
| Số video | [100 lượt tải lên mỗi ngày](https://developers.google.com/youtube/data/determine_quota_cost) cho cả ứng dụng | Đăng thẳng: khoảng [15 bài mỗi ngày](https://developers.tiktok.com/docs/en/content-sharing-guidelines) mỗi tài khoản. Bản nháp: tối đa [5 bản chờ trong 24 giờ](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video) |
| Độ dài chữ | [Tiêu đề 100, mô tả 5.000 ký tự](https://developers.google.com/youtube/v3/docs/videos?hl=en) | [Caption 2.200 ký tự](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post) |
| Đăng nhập | Để ứng dụng ở chế độ Testing thì [7 ngày phải đăng nhập lại](https://support.google.com/cloud/answer/15549945?hl=en). Chuyển sang Production sẽ hết | Refresh token dùng được [365 ngày](https://developers.tiktok.com/docs/en/oauth-user-access-token-management) |

### Hai hướng cho TikTok

|  | Dùng cá nhân | Phát hành cho nhiều người |
| --- | --- | --- |
| Cách đăng | Gửi bản nháp vào hộp thư TikTok, bạn mở điện thoại bấm đăng | Đăng thẳng, công khai |
| Mô tả | API bản nháp [không có trường caption](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video), phải dán tay | Gửi kèm tự động |
| Điều kiện | Dùng [sandbox, tối đa 10 tài khoản](https://developers.tiktok.com/docs/en/add-a-sandbox), không cần duyệt | Cần [website, chính sách riêng tư, điều khoản và video demo](https://developers.tiktok.com/docs/en/app-review-guidelines) |
| Điểm chưa chắc | Sandbox không hỗ trợ video công khai. Cần thử thật xem bản nháp có đăng công khai được không | Có thể bị từ chối. TikTok không công bố thời gian duyệt |

TikTok ghi rõ ứng dụng [không được dành cho mục đích cá nhân](https://developers.tiktok.com/docs/en/app-review-guidelines), và công cụ chỉ để đăng lên các tài khoản do nhóm mình quản lý [cũng không đạt](https://developers.tiktok.com/docs/en/content-sharing-guidelines).

Không nên dùng cách giả lập trình duyệt để đăng TikTok tự động. Cách này dễ hỏng khi TikTok đổi giao diện và có nguy cơ khiến tài khoản bị khóa.

### Facebook

Bổ sung 25/12/2026 theo yêu cầu. Facebook gần với YouTube hơn TikTok: tự động hoàn toàn và [tự giữ giờ hẹn](https://developers.facebook.com/docs/graph-api/reference/page/videos/), từ 10 phút đến 6 tháng. Hai giới hạn: chỉ đăng lên Trang, không đăng lên trang cá nhân, và ứng dụng phải ở chế độ Live thì người khác mới thấy bài.

Có tùy chọn Video hoặc [Reels](https://developers.facebook.com/docs/video-api/guides/reels-publishing) cho từng bài. Từ năm 2025 Facebook [chuyển dần mọi video mới thành Reels](https://about.fb.com/news/2025/06/making-it-easier-create-videos-facebook/), nên cần thử với Trang thật xem hai lựa chọn khác nhau thế nào. YouTube không có tùy chọn tương tự: video dọc hoặc vuông dài đến 3 phút [tự động là Shorts](https://support.google.com/youtube/answer/15424877?hl=en).

## Tính năng

### Bản đầu

Từ ý tưởng của bạn:

- Chọn một hoặc nhiều video, kéo thả cả thư mục.
- Đăng ngay hoặc hẹn giờ cho từng video.
- Mô tả riêng cho từng video, và tách riêng cho YouTube và TikTok vì giới hạn chữ khác nhau.

Nên có ngay từ đầu:

- **Hàng đợi có trạng thái:** chờ, đang tải, đã đăng, lỗi. Lỗi thì hiện lý do và nút thử lại.
- **Rải lịch tự động:** ví dụ 10 video, mỗi ngày 2 video lúc 11:00 và 19:00.
- **Xử lý lỡ giờ:** khi máy tắt lúc đến lịch TikTok, lần mở sau app hỏi gửi ngay hay dời lịch.
- **Kiểm tra trước khi đăng:** định dạng, thời lượng, độ dài chữ.
- **Chống đăng trùng:** cảnh báo khi một file đã đăng lên cùng kênh.
- **Khai báo bắt buộc của YouTube:** nội dung cho trẻ em, nội dung tạo bằng AI.
- **Sao chép caption TikTok:** một nút bấm để dán khi hoàn tất bản nháp.

### Bổ sung sau

- Mẫu mô tả và bộ hashtag dùng lại.
- Nhiều kênh YouTube và nhiều tài khoản TikTok.
- Thumbnail và playlist cho YouTube.
- Xem lịch đăng dạng tháng.
- Nhập mô tả hàng loạt từ Excel hoặc CSV.
- AI gợi ý tiêu đề, mô tả, hashtag.
- Instagram Reels.

## Công nghệ và kiến trúc

Chọn Electron với TypeScript, không cần máy chủ cho bản dùng cá nhân.

```mermaid
flowchart TD
  subgraph APP["Ứng dụng trên máy của bạn"]
    UI["Giao diện<br/>Thêm video, viết mô tả, chọn giờ"] --> Q["Hàng đợi (SQLite)<br/>Video, lịch, trạng thái"]
    Q --> S["Bộ lập lịch<br/>Chạy nền, thử lại khi mất mạng"]
    S --> YC["Kết nối YouTube<br/>Tải lên ngay, kèm giờ hẹn publishAt"]
    S --> TC["Kết nối TikTok<br/>Chỉ gửi khi đến giờ, máy phải bật"]
  end
  YC --> Y["YouTube<br/>Tự công khai đúng giờ, kể cả khi máy tắt"]
  TC --> T["TikTok<br/>Bản nháp vào hộp thư, bạn bấm đăng"]
```

| Phần | Chọn | Lý do |
| --- | --- | --- |
| Khung ứng dụng | Electron | Một ngôn ngữ cho toàn bộ, xem trước video giống nhau trên ba hệ điều hành |
| Giao diện | React | Nhiều thư viện sẵn cho bảng, lịch, kéo thả |
| Lưu dữ liệu | SQLite | Một file trên máy, không cần cài thêm |
| Token đăng nhập | Kho khóa của hệ điều hành | Không lưu mật khẩu hay token dạng chữ thường |
| Đọc thông tin video | Trình phát có sẵn trong Electron | Đủ để xem trước và kiểm tra thời lượng, không phải đóng kèm ffprobe |

Tauri là phương án thay thế: file cài nhẹ hơn và ít tốn RAM hơn. Đổi lại phải viết thêm Rust, và mỗi hệ điều hành dùng một trình hiển thị web khác nhau nên phải kiểm thử nhiều hơn.

Nếu phát hành cho người khác, cần thêm một máy chủ nhỏ. TikTok bắt buộc gửi [`client_secret`](https://developers.tiktok.com/docs/en/oauth-user-access-token-management) khi lấy token, và không được nhúng khóa này vào phần mềm gửi cho người dùng.

## Lộ trình

| Giai đoạn | Làm gì | Xong khi |
| --- | --- | --- |
| 1. Thử API | Đăng ký ứng dụng Google và TikTok, viết script tải thử | Một video hẹn giờ tự công khai trên YouTube, và một bản nháp TikTok đăng công khai được từ điện thoại |
| 2. Lõi | Hàng đợi, bộ lập lịch, đăng nhập, tải tiếp khi rớt mạng | Tắt app giữa chừng rồi mở lại vẫn đăng đủ, không trùng |
| 3. Giao diện | Danh sách video, mô tả từng video, rải lịch, trạng thái | Đăng được 10 video từ một thư mục |
| 4. Đóng gói | Bộ cài cho Windows, macOS, Linux | Cài và chạy được trên cả ba |
| 5. Mở rộng | Các tính năng bổ sung, hoặc hồ sơ kiểm duyệt TikTok nếu phát hành | Theo hướng bạn chọn |

**Cập nhật 25/12/2026:** giai đoạn 2 và 3 được làm trước, có chế độ mô phỏng để dùng thử. Giai đoạn 1 với tài khoản thật chờ đến khi có khóa API.

Giai đoạn 1 trả lời điểm chưa chắc nhất: sandbox TikTok có đủ cho nhu cầu cá nhân không. Nếu không, bản đầu chỉ có YouTube, còn phần TikTok dừng ở nhắc giờ, mở thư mục video và sao chép caption.

## Rủi ro và chi phí

- **YouTube hiện cảnh báo “ứng dụng chưa xác minh”:** bấm bỏ qua được khi [dùng cá nhân](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification). Ứng dụng chưa xác minh chỉ nhận [tối đa 100 người dùng](https://support.google.com/cloud/answer/15549945?hl=en).
- **Phát hành trên macOS:** cần tài khoản Apple Developer, [99 USD mỗi năm](https://v2.tauri.app/distribute/sign/macos/). Chạy trên máy của bạn thì chưa cần.
- **Chính sách nền tảng thay đổi:** phần kết nối YouTube và TikTok được tách riêng, để sửa một bên không ảnh hưởng bên kia.
- **TikTok cấm chèn logo hoặc chữ quảng cáo:** phần mềm [không được tự thêm watermark](https://developers.tiktok.com/docs/en/content-sharing-guidelines) vào video.
