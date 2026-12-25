# Video Publish

Ứng dụng đăng video lên YouTube, TikTok và Trang Facebook từ máy tính. Chọn nhiều video một lúc, viết mô tả riêng cho từng nơi, rồi đăng ngay hoặc hẹn giờ.

## Tải và cài đặt

Tải bộ cài ở trang [Releases](https://github.com/thehuy2000/VideoPublish/releases/latest).

| Hệ điều hành | File cần tải |
| --- | --- |
| Windows | `Video-Publish-Setup-0.1.0.exe` |
| Ubuntu, Debian (64-bit Intel/AMD) | `video-publish_0.1.0_amd64.deb` |

**Windows:** mở file `.exe` và làm theo hướng dẫn. Bộ cài chưa được ký nên Windows có thể hiện cảnh báo SmartScreen. Bấm **More info**, rồi **Run anyway**.

**Ubuntu, Debian:** mở terminal trong thư mục chứa file vừa tải và chạy:

```
sudo apt install ./video-publish_0.1.0_amd64.deb
```

Sau đó mở **Video Publish** từ danh sách ứng dụng.

macOS chưa có bộ cài sẵn. Bạn có thể [chạy từ mã nguồn](#chạy-từ-mã-nguồn).

## Dùng thử không cần tài khoản

Vào **Cài đặt**, bật **Chế độ mô phỏng**. Bạn thử được mọi chức năng mà không gửi gì lên mạng. Khi muốn đăng thật, tắt chế độ này. Bài đã đưa vào hàng đợi lúc mô phỏng sẽ không được đăng thật.

## Kết nối tài khoản

Mỗi nơi đăng cần một bộ khóa do bạn tự đăng ký, miễn phí. Chỉ cần làm một lần, và chỉ với những nơi bạn muốn đăng.

1. Lấy khóa theo [hướng dẫn đăng ký](docs/dang-ky-ung-dung.md).
2. Trong **Cài đặt**, điền khóa vào đúng nền tảng rồi bấm **Lưu khóa**.
3. Bấm nút **Đăng nhập** của nền tảng đó và cấp đủ các quyền được hỏi.
4. Với Facebook, chọn Trang muốn đăng. Facebook không cho ứng dụng đăng lên trang cá nhân.

Đừng gửi khóa cho người khác.

## Đăng video

1. Ở **Soạn bài**, kéo video hoặc cả thư mục vào cửa sổ. Ứng dụng nhận MP4, MOV và WebM.
2. Chọn từng video trong danh sách, rồi chọn nơi đăng và viết tiêu đề, mô tả.
3. Chọn **Đăng ngay** hoặc **Hẹn giờ**.
4. Bấm **Đưa … video vào hàng đợi**. Muốn đăng riêng video đang mở thì bấm **Chỉ video này**.

Khi có nhiều video:

- **Rải lịch** tự chia giờ đăng, ví dụ mỗi ngày 2 video lúc 11:00 và 19:00.
- **Dùng nơi đăng, quyền xem và khai báo này cho mọi video** chép các lựa chọn đó, cả Video hay Reels, sang những video còn lại. Tiêu đề và mô tả vẫn giữ riêng.

### Mỗi nơi đăng một cách khác nhau

| | YouTube | TikTok | Facebook |
| --- | --- | --- | --- |
| Cách đăng | Tự động | Gửi vào hộp thư TikTok, bạn bấm đăng trên điện thoại | Tự động, công khai lên Trang |
| Khi hẹn giờ | Tải lên trước, YouTube tự công khai | Đến giờ mới gửi | Tải lên trước, Facebook tự đăng |
| Máy có cần bật đúng giờ? | Không, nếu đã tải lên xong | Có, và ứng dụng phải đang chạy | Không, nếu đã tải lên xong. Hẹn dưới 11 phút thì có |
| Giới hạn | Tiêu đề 100 ký tự, mô tả 5.000 ký tự | Mô tả 2.200 ký tự, video đến 10 phút và 4 GB | Hẹn trước tối đa 6 tháng, Reels 29 ngày |

### Shorts và Reels

- **YouTube Shorts:** YouTube tự xếp loại, ứng dụng không chọn thay được. Video dọc hoặc vuông dài đến 3 phút là Shorts, còn lại là video thường. **Soạn bài** cho biết trước video sẽ thuộc loại nào.
- **Facebook Reels:** chọn **Video** hoặc **Reels** cho từng bài. Reels cần video dọc 9:16, từ 540 × 960 trở lên, dài 3 đến 90 giây. Facebook đang chuyển dần mọi video mới thành Reels, nên bài đăng dạng Video vẫn có thể hiện như Reels.

### Hoàn tất bài TikTok

1. Khi ứng dụng báo video đã vào hộp thư, mở TikTok trên điện thoại và bấm vào thông báo.
2. Dán mô tả rồi đăng. Nút **Sao chép mô tả** nằm trong **Hàng đợi**. Nó chép vào bộ nhớ tạm của máy tính, nên bạn cần tự chuyển sang điện thoại.
3. Quay lại **Hàng đợi**, bấm **Tôi đã đăng**.

## Theo dõi hàng đợi

- **Cần bạn xử lý:** bài bị lỗi, bài lỡ giờ hẹn và bài TikTok chờ bạn bấm đăng.
- **Sắp đăng:** bài đang chờ, đang tải lên hoặc đã hẹn giờ.
- **Đã xong:** bài đã đăng.

Xóa một bài khỏi hàng đợi không gỡ video đã tải lên. Muốn gỡ, hãy xóa ngay trên YouTube, TikTok hoặc Facebook.

## Câu hỏi thường gặp

**Đóng cửa sổ rồi ứng dụng có chạy tiếp không?** Có, ở khay hệ thống. Muốn tắt hẳn, bấm chuột phải vào biểu tượng ở khay và chọn **Thoát hẳn**.

**Làm sao để không lỡ giờ TikTok?** Trong **Cài đặt**, bật **Tự chạy khi mở máy**, và để máy không ngủ vào giờ hẹn.

**Nếu lỡ giờ hẹn thì sao?** Ứng dụng không tự đăng muộn. Bài sẽ nằm ở **Cần bạn xử lý** để bạn chọn **Đăng ngay** hoặc **Sửa** giờ.

**Mất mạng khi đang tải lên thì sao?** Ứng dụng tự thử lại. YouTube và Facebook tải tiếp phần còn lại, TikTok gửi lại từ đầu.

**Có được xóa hay di chuyển file video không?** Hãy giữ nguyên file đến khi video tải lên xong.

**Gặp thông báo lỗi khi đăng nhập hoặc đăng bài?** Xem [bảng lỗi thường gặp](docs/dang-ky-ung-dung.md#khi-gặp-lỗi).

## Chạy từ mã nguồn

Cần Node.js 22 trở lên. Trong thư mục mã nguồn, chạy:

```
npm install
npm start
```

Kế hoạch và lý do chọn công nghệ nằm trong [PLAN.md](PLAN.md).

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
