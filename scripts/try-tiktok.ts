import { parseArgs } from "node:util";
import { sleep } from "../src/core/errors.ts";
import { getAccessToken } from "../src/core/oauth.ts";
import { fileTokenStore } from "../src/core/tokens.ts";
import { getTikTokStatus, tiktokProvider, uploadTikTokDraft } from "../src/platforms/tiktok.ts";
import { requireEnv, run, showLoginUrl, showProgress } from "./shared.ts";

const USAGE = `Cách dùng:
  npm run tiktok -- --file video.mp4       Gửi video vào hộp thư TikTok
  npm run tiktok -- --status <mã>          Xem lại trạng thái một lần gửi trước`;
const POLL_INTERVAL_MS = 10_000;
const WAIT_MS = 15 * 60_000;

run(async () => {
  const { values } = parseArgs({
    options: { file: { type: "string" }, status: { type: "string" } },
  });
  if (!values.file === !values.status) throw new Error(USAGE);

  const [clientKey, clientSecret] = requireEnv("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET");
  const provider = tiktokProvider(clientKey!, clientSecret!);
  const token = await getAccessToken(provider, fileTokenStore("tiktok"), showLoginUrl);

  const publishId =
    values.status ?? (await uploadTikTokDraft(token, values.file!, { onProgress: showProgress }));
  console.log(`\nMã lần gửi: ${publishId}`);

  const deadline = Date.now() + WAIT_MS;
  let previous = "";
  while (Date.now() < deadline) {
    const { status, failReason, publicPostIds } = await getTikTokStatus(token, publishId);
    if (status !== previous) {
      previous = status;
      if (status === "SEND_TO_USER_INBOX") {
        console.log("Video đã vào hộp thư. Mở TikTok trên điện thoại, bấm thông báo, chọn");
        console.log("\"Mọi người\" rồi đăng. Script chờ tối đa 15 phút, bấm Ctrl+C để dừng.");
      } else if (status !== "PUBLISH_COMPLETE" && status !== "FAILED") {
        console.log(`Trạng thái: ${status}`);
      }
    }
    if (status === "FAILED") throw new Error(`TikTok từ chối video: ${failReason ?? "không rõ"}`);
    if (status === "PUBLISH_COMPLETE") {
      // Mã bài chỉ có sau khi bài công khai qua kiểm duyệt, nên không có mã chưa phải là lỗi.
      console.log(
        publicPostIds.length > 0
          ? `Đã đăng CÔNG KHAI. Mã bài: ${publicPostIds.join(", ")}`
          : "Đã đăng, nhưng TikTok chưa xác nhận là công khai. Chờ vài phút rồi chạy lại\n" +
              `với --status ${publishId}, và mở bài bằng một tài khoản khác để kiểm tra.`,
      );
      return;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  console.log(`Chưa thấy bạn đăng. Kiểm tra lại sau: npm run tiktok -- --status ${publishId}`);
});
