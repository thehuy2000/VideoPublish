export type Platform = "youtube" | "tiktok" | "facebook";
export type Privacy = "private" | "unlisted" | "public";
/** Đăng lên Facebook dưới dạng video thường hay Reels. */
export type FacebookFormat = "video" | "reel";

export const PLATFORM_NAMES: Record<Platform, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  facebook: "Facebook",
};
export const PLATFORMS = Object.keys(PLATFORM_NAMES) as Platform[];

/**
 * queued        chờ đến lượt hoặc chờ đến giờ
 * uploading     đang tải lên
 * processing    đã tải xong, nền tảng đang xử lý
 * scheduled     đã nằm trên YouTube hoặc Facebook, chờ đến giờ tự công khai
 * waiting_user  đã vào hộp thư TikTok, chờ người dùng bấm đăng trên điện thoại
 * done          xong
 * failed        lỗi, cần người dùng xem
 * missed        lỡ giờ hẹn vì ứng dụng không chạy, chờ người dùng quyết định
 */
export type PostStatus =
  | "queued"
  | "uploading"
  | "processing"
  | "scheduled"
  | "waiting_user"
  | "done"
  | "failed"
  | "missed";

/** Một video gửi lên một nền tảng. Video đăng nhiều nơi sẽ thành nhiều Post. */
export interface Post {
  id: number;
  platform: Platform;
  file: string;
  fingerprint: string;
  /** Chỉ gửi cho YouTube. Các nơi khác dùng để hiện trong danh sách. */
  title: string;
  description: string;
  privacy: Privacy;
  madeForKids: boolean;
  syntheticMedia: boolean;
  /** Chỉ dùng cho Facebook. Các nơi khác luôn là "video". */
  format: FacebookFormat;
  /** Giờ hẹn, mili giây. null = đăng ngay. */
  publishAt: number | null;
  status: PostStatus;
  attempts: number;
  /** Không đụng tới Post này trước thời điểm đó: chờ thử lại, hoặc chờ lần kiểm tra kế tiếp. */
  nextRunAt: number;
  error: string | null;
  note: string | null;
  remoteId: string | null;
  /** Dữ liệu để tiếp tục lần tải dở: địa chỉ phiên YouTube, mã lần gửi TikTok, hoặc phiên Facebook. */
  resume: string | null;
  /** Bài đăng giả lập, không gửi gì lên mạng. */
  simulated: boolean;
  createdAt: number;
}

export type NewPost = Pick<
  Post,
  | "platform"
  | "file"
  | "fingerprint"
  | "title"
  | "description"
  | "privacy"
  | "madeForKids"
  | "syntheticMedia"
  | "format"
  | "publishAt"
  | "simulated"
>;

/** Những phần người dùng được sửa khi bài chưa tải lên. */
export type PostEdit = Pick<Post, "title" | "description" | "publishAt">;
