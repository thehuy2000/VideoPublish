import type { Post } from "../core/types.ts";
import type { Outcome, PublishContext, Publisher } from "./publisher.ts";
import { getTikTokStatus, uploadTikTokDraft, type TikTokStatus } from "./tiktok.ts";

export class TikTokPublisher implements Publisher {
  constructor(
    readonly isReady: () => Promise<boolean>,
    private readonly getToken: () => Promise<string>,
    private readonly apiUrl?: string,
  ) {}

  async publish(post: Post, context: PublishContext): Promise<Outcome> {
    const token = await this.getToken();
    if (post.resume) {
      // Lần trước bị ngắt giữa chừng. Nếu TikTok đã nhận đủ thì không gửi lại, tránh hai bản nháp.
      const outcome = toOutcome(await getTikTokStatus(token, post.resume, { apiUrl: this.apiUrl }));
      if (outcome.status === "waiting_user" || outcome.status === "done") {
        return { ...outcome, remoteId: post.resume };
      }
    }
    const publishId = await uploadTikTokDraft(token, post.file, {
      apiUrl: this.apiUrl,
      signal: context.signal,
      onProgress: context.onProgress,
      onPublishId: context.saveResume,
    });
    return { status: "processing", remoteId: publishId };
  }

  async check(post: Post): Promise<Outcome | null> {
    if (!post.remoteId) return null;
    const token = await this.getToken();
    const outcome = toOutcome(await getTikTokStatus(token, post.remoteId, { apiUrl: this.apiUrl }));
    return outcome.status === post.status ? null : outcome;
  }
}

function toOutcome({ status, failReason, publicPostIds }: TikTokStatus): Outcome {
  switch (status) {
    case "SEND_TO_USER_INBOX":
      return { status: "waiting_user" };
    case "PUBLISH_COMPLETE":
      return {
        status: "done",
        note:
          publicPostIds.length > 0
            ? "TikTok xác nhận bài đã công khai."
            : "Đã đăng. TikTok chưa xác nhận là công khai, hãy mở bài để kiểm tra.",
      };
    case "FAILED":
      return { status: "failed", error: `TikTok từ chối video: ${failReason ?? "không rõ lý do"}.` };
    default:
      return { status: "processing" };
  }
}
