import { parseArgs } from "node:util";
import { getAccessToken } from "../src/core/oauth.ts";
import { fileTokenStore } from "../src/core/tokens.ts";
import { validateYouTubeVideo, type YouTubeVideo } from "../src/core/validation.ts";
import { uploadToYouTube, youtubeProvider } from "../src/platforms/youtube.ts";
import { parseLocalTime, requireEnv, run, showLoginUrl, showProgress } from "./shared.ts";

const USAGE = `Cách dùng:
  npm run youtube -- --file video.mp4 --title "Tiêu đề" [tùy chọn]

Tùy chọn:
  --description "..."        Mô tả
  --at "2026-12-26 19:00"    Giờ công khai, theo giờ của máy
  --privacy private          private (mặc định), unlisted hoặc public. Bỏ qua khi có --at
  --kids                     Video dành cho trẻ em
  --ai                       Video có nội dung giống thật tạo bằng AI`;

run(async () => {
  const { values } = parseArgs({
    options: {
      file: { type: "string" },
      title: { type: "string" },
      description: { type: "string", default: "" },
      at: { type: "string" },
      privacy: { type: "string", default: "private" },
      kids: { type: "boolean", default: false },
      ai: { type: "boolean", default: false },
    },
  });
  if (!values.file || !values.title) throw new Error(USAGE);
  if (!["private", "unlisted", "public"].includes(values.privacy)) throw new Error(USAGE);

  const video: YouTubeVideo = {
    file: values.file,
    title: values.title,
    description: values.description,
    privacy: values.privacy as YouTubeVideo["privacy"],
    publishAt: values.at ? parseLocalTime(values.at) : undefined,
    madeForKids: values.kids,
    syntheticMedia: values.ai,
  };
  const problems = validateYouTubeVideo(video);
  if (problems.length > 0) throw new Error(problems.join("\n"));

  const [clientId, clientSecret] = requireEnv("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  const provider = youtubeProvider(clientId!, clientSecret!);
  const token = await getAccessToken(provider, fileTokenStore("youtube"), showLoginUrl);
  const result = await uploadToYouTube(token, video, { onProgress: showProgress });

  console.log(`\nTải lên xong: https://www.youtube.com/watch?v=${result.id}`);
  if (!video.publishAt) {
    console.log(`Chế độ hiển thị: ${result.status?.privacyStatus ?? "không rõ"}`);
  } else if (result.status?.publishAt) {
    const time = new Date(result.status.publishAt).toLocaleString("vi-VN");
    console.log(`YouTube sẽ tự công khai lúc ${time}. Bạn có thể tắt máy.`);
  } else {
    throw new Error("YouTube không xác nhận giờ hẹn. Kiểm tra video trong YouTube Studio.");
  }
});
