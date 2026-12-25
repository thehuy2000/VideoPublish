import { PLATFORMS, type FacebookFormat, type Privacy } from "./types.ts";

/** Các định dạng ứng dụng nhận. */
export const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

export const YOUTUBE_TITLE_LIMIT = 100;
export const YOUTUBE_DESCRIPTION_LIMIT = 5000;
export const TIKTOK_CAPTION_LIMIT = 2200;
/** Facebook nhận giờ hẹn xa nhất là 6 tháng. */
const FACEBOOK_MAX_AHEAD_MS = 180 * 24 * 60 * 60_000;
/** Riêng Reels chỉ hẹn được trong 29 ngày. */
const REEL_MAX_AHEAD_MS = 29 * 24 * 60 * 60_000;
const REEL_MIN_SECONDS = 3;
const REEL_MAX_SECONDS = 90;
const REEL_MIN_WIDTH = 540;
const REEL_MIN_HEIGHT = 960;
const SHORTS_MAX_SECONDS = 180;
const TIKTOK_MAX_SECONDS = 600;
const TIKTOK_MAX_BYTES = 4_000_000_000;

export interface YouTubeVideo {
  file: string;
  title: string;
  description: string;
  privacy: Privacy;
  /** Có giờ hẹn thì video ở chế độ riêng tư đến đúng giờ rồi YouTube tự công khai. */
  publishAt?: Date;
  madeForKids: boolean;
  /** Video có nội dung giống thật được tạo hoặc chỉnh sửa bằng AI. */
  syntheticMedia: boolean;
}

/** Video đang soạn, chưa vào hàng đợi. */
export interface Draft {
  id: string;
  file: string;
  name: string;
  size: number;
  fingerprint: string;
  /** Tính bằng giây. null khi máy không đọc được định dạng này. */
  duration: number | null;
  /** Kích thước khung hình. null khi máy không đọc được định dạng này. */
  width: number | null;
  height: number | null;
  youtube: boolean;
  tiktok: boolean;
  facebook: boolean;
  title: string;
  description: string;
  caption: string;
  facebookText: string;
  facebookFormat: FacebookFormat;
  privacy: Privacy;
  madeForKids: boolean;
  syntheticMedia: boolean;
  publishAt: number | null;
}

/** Độ dài theo số ký tự người đọc thấy, không phải số đơn vị UTF-16. */
export const countCharacters = (text: string) => [...text].length;

export function validateYouTubeVideo(
  video: Pick<YouTubeVideo, "title" | "description" | "publishAt">,
  now = new Date(),
): string[] {
  const problems: string[] = [];
  if (!video.title.trim()) problems.push("Thiếu tiêu đề.");
  if (countCharacters(video.title) > YOUTUBE_TITLE_LIMIT) {
    problems.push("Tiêu đề dài quá 100 ký tự.");
  }
  if (countCharacters(video.description) > YOUTUBE_DESCRIPTION_LIMIT) {
    problems.push("Mô tả YouTube dài quá 5.000 ký tự.");
  }
  if (/[<>]/.test(video.title + video.description)) {
    problems.push("Tiêu đề và mô tả YouTube không được chứa ký tự < hoặc >.");
  }
  // Nếu giờ hẹn đã qua, YouTube công khai video ngay lập tức.
  if (video.publishAt && !(video.publishAt.getTime() > now.getTime())) {
    problems.push("Giờ hẹn phải ở tương lai.");
  }
  return problems;
}

export function validateTikTokCaption(caption: string): string[] {
  // TikTok đếm theo đơn vị UTF-16, giống như thuộc tính length.
  return caption.length > TIKTOK_CAPTION_LIMIT ? ["Mô tả TikTok dài quá 2.200 ký tự."] : [];
}

export function validateFacebookTime(
  publishAt: number | null,
  format: FacebookFormat,
  now = Date.now(),
): string[] {
  const [limit, name] =
    format === "reel" ? [REEL_MAX_AHEAD_MS, "29 ngày"] : [FACEBOOK_MAX_AHEAD_MS, "6 tháng"];
  return publishAt !== null && publishAt - now > limit
    ? [`Facebook ${format === "reel" ? "Reels " : ""}chỉ nhận giờ hẹn trong vòng ${name}.`]
    : [];
}

type Shape = Pick<Draft, "duration" | "width" | "height">;

/** Bỏ qua phần không đọc được: khi đó Facebook sẽ tự kiểm tra lúc nhận video. */
function validateReel({ duration, width, height }: Shape): string[] {
  const problems: string[] = [];
  if (duration !== null && (duration < REEL_MIN_SECONDS || duration > REEL_MAX_SECONDS)) {
    problems.push("Facebook Reels chỉ nhận video dài từ 3 đến 90 giây.");
  }
  if (width !== null && height !== null) {
    if (width >= height) problems.push("Facebook Reels cần video dọc, tỉ lệ 9:16.");
    else if (width < REEL_MIN_WIDTH || height < REEL_MIN_HEIGHT) {
      problems.push("Facebook Reels cần video từ 540 × 960 trở lên.");
    }
  }
  return problems;
}

/**
 * YouTube không cho chọn mà tự xếp loại: video dọc hoặc vuông dài đến 3 phút là Shorts.
 * null khi chưa đọc được kích thước hoặc độ dài.
 */
export function isYouTubeShort({ duration, width, height }: Shape): boolean | null {
  if (duration === null || width === null || height === null) return null;
  return width <= height && duration <= SHORTS_MAX_SECONDS;
}

export function validateDraft(draft: Draft, now = Date.now()): string[] {
  const problems: string[] = [];
  if (!PLATFORMS.some((platform) => draft[platform])) problems.push("Chọn ít nhất một nơi đăng.");
  if (draft.publishAt !== null && !(draft.publishAt > now)) problems.push("Giờ hẹn phải ở tương lai.");
  if (draft.youtube) {
    problems.push(...validateYouTubeVideo({ title: draft.title, description: draft.description }));
  }
  if (draft.tiktok) {
    problems.push(...validateTikTokCaption(draft.caption));
    if (draft.duration !== null && draft.duration > TIKTOK_MAX_SECONDS) {
      problems.push("TikTok chỉ nhận video đến 10 phút.");
    }
    if (draft.size > TIKTOK_MAX_BYTES) problems.push("TikTok chỉ nhận file đến 4 GB.");
  }
  if (draft.facebook) {
    problems.push(...validateFacebookTime(draft.publishAt, draft.facebookFormat, now));
    if (draft.facebookFormat === "reel") problems.push(...validateReel(draft));
  }
  return problems;
}
