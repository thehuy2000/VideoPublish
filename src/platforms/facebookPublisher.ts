import { ApiError, isRetryable, sleep } from "../core/errors.ts";
import { LoginRequiredError } from "../core/oauth.ts";
import type { Post } from "../core/types.ts";
import {
  getFacebookVideo,
  publishFacebookReel,
  publishFacebookVideo,
  uploadFacebookReel,
  uploadFacebookVideo,
  type FacebookOptions,
  type FacebookPage,
  type FacebookUpload,
  type ReelUpload,
} from "./facebook.ts";
import type { Outcome, PublishContext, Publisher } from "./publisher.ts";

/** Facebook chỉ nhận giờ hẹn cách hiện tại ít nhất 10 phút; cộng thêm một phút cho chắc. */
const MIN_SCHEDULE_MS = 11 * 60_000;
const LATE_GRACE_MS = 10 * 60_000;
const PUBLISH_DEADLINE_MS = 24 * 60 * 60_000;
const WAIT_STEP_MS = 1000;

type Resume = (FacebookUpload | ReelUpload) & {
  pageId: string;
  /** Đã gửi lệnh đăng, nhưng chưa chắc Facebook đã nhận. */
  finishing?: boolean;
};

export interface FacebookAccount {
  isReady(): boolean;
  /** Trang đang chọn. */
  currentPage(): FacebookPage;
  /** Trang của một bài đã tải lên trước đó, có thể khác Trang đang chọn. */
  findPage(id: string): FacebookPage | undefined;
  /** Token bị thu hồi: phải đăng nhập lại. */
  expire(): void;
}

export class FacebookPublisher implements Publisher {
  constructor(
    private readonly account: FacebookAccount,
    private readonly options: Pick<FacebookOptions, "graphUrl" | "videoUrl" | "retryDelayMs"> = {},
    private readonly now: () => number = Date.now,
  ) {}

  async isReady(): Promise<boolean> {
    return this.account.isReady();
  }

  publish(post: Post, context: PublishContext): Promise<Outcome> {
    return this.withLogin(async () => {
      const saved = post.resume ? (JSON.parse(post.resume) as Resume) : null;
      const savedPage = saved && this.account.findPage(saved.pageId);
      const page = savedPage || this.account.currentPage();
      const remoteId = (videoId: string) => `${page.id}/${videoId}`;

      if (saved?.finishing && savedPage) {
        // Phản hồi của lệnh đăng bị mất: hỏi lại trước, để không đăng hai lần.
        const video = await getFacebookVideo(page.token, saved.videoId, this.options.graphUrl);
        if (video?.published) return { status: "processing", remoteId: remoteId(saved.videoId) };
        if (video?.scheduled) return { status: "scheduled", remoteId: remoteId(saved.videoId) };
      }

      const save = (upload: FacebookUpload | ReelUpload, finishing = false) =>
        context.saveResume(JSON.stringify({ ...upload, pageId: page.id, finishing } satisfies Resume));
      const options = { ...this.options, signal: context.signal };
      const uploadOptions = { ...options, onProgress: context.onProgress, onUpload: save };
      const previous = savedPage ? saved : null;

      let videoId: string;
      let finish: (publishAt: number | null) => Promise<void>;
      if (post.format === "reel") {
        const upload = await uploadFacebookReel(page, post.file, previous as ReelUpload | null, uploadOptions);
        videoId = upload.videoId;
        finish = (publishAt) => {
          save(upload, true);
          return publishFacebookReel(page, upload, post.description, publishAt, options);
        };
      } else {
        const upload = await uploadFacebookVideo(page, post.file, previous as FacebookUpload | null, uploadOptions);
        videoId = upload.videoId;
        finish = (publishAt) => {
          save(upload, true);
          return publishFacebookVideo(page, upload, post.description, publishAt, options);
        };
      }

      let publishAt = post.publishAt;
      if (publishAt !== null && publishAt - this.now() < MIN_SCHEDULE_MS) {
        // Quá sát giờ để Facebook tự hẹn: giữ video đã tải, đợi đến giờ rồi đăng ngay.
        while (this.now() < publishAt) {
          await sleep(Math.min(WAIT_STEP_MS, publishAt - this.now()));
          context.signal.throwIfAborted();
        }
        if (this.now() - publishAt > LATE_GRACE_MS) return { status: "missed" };
        publishAt = null;
      }
      try {
        await finish(publishAt);
      } catch (error) {
        // Bị từ chối hẳn thì chắc chắn chưa đăng. Lần thử sau phải tải lại từ đầu.
        if (error instanceof ApiError && !isRetryable(error)) context.saveResume(null);
        throw error;
      }
      return {
        status: publishAt === null ? "processing" : "scheduled",
        remoteId: remoteId(videoId),
      };
    });
  }

  check(post: Post, now: number): Promise<Outcome | null> {
    return this.withLogin(async () => {
      const [pageId, videoId] = post.remoteId?.split("/") ?? [];
      if (!pageId || !videoId || (post.status === "scheduled" && now < (post.publishAt ?? 0))) return null;
      const page = this.account.findPage(pageId);
      if (!page) throw new Error("Bài này thuộc một Trang chưa được kết nối lại.");
      const video = await getFacebookVideo(page.token, videoId, this.options.graphUrl);
      if (!video) return { status: "failed", error: "Video không còn trên Facebook." };
      if (video.encoding === "error") {
        const reason = video.error ? ` Lý do: ${video.error}` : "";
        return { status: "failed", error: `Facebook không xử lý được video này.${reason}` };
      }
      if (video.published && video.encoding !== "processing") return { status: "done" };
      if (now - (post.publishAt ?? post.createdAt) > PUBLISH_DEADLINE_MS) {
        return { status: "failed", error: "Đã quá một ngày nhưng Facebook chưa đăng video." };
      }
      return null;
    });
  }

  private async withLogin<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "190")) throw error;
      this.account.expire();
      throw new LoginRequiredError("Facebook");
    }
  }
}
