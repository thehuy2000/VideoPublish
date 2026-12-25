import type { Post } from "../core/types.ts";
import type { Outcome, PublishContext, Publisher } from "./publisher.ts";
import { getYouTubePrivacy, uploadToYouTube } from "./youtube.ts";

const PUBLISH_DEADLINE_MS = 24 * 60 * 60_000;

export class YouTubePublisher implements Publisher {
  constructor(
    readonly isReady: () => Promise<boolean>,
    private readonly getToken: () => Promise<string>,
  ) {}

  async publish(post: Post, context: PublishContext): Promise<Outcome> {
    const result = await uploadToYouTube(
      this.getToken,
      {
        file: post.file,
        title: post.title,
        description: post.description,
        privacy: post.privacy,
        publishAt: post.publishAt === null ? undefined : new Date(post.publishAt),
        madeForKids: post.madeForKids,
        syntheticMedia: post.syntheticMedia,
      },
      {
        signal: context.signal,
        onProgress: context.onProgress,
        sessionUrl: post.resume ?? undefined,
        onSession: context.saveResume,
      },
    );
    if (post.publishAt !== null) {
      if (!result.status?.publishAt && result.status?.privacyStatus !== "public") {
        return {
          status: "failed",
          remoteId: result.id,
          error: "Video đã lên YouTube ở chế độ riêng tư nhưng YouTube không nhận giờ hẹn. Đặt giờ trong YouTube Studio.",
        };
      }
      return { status: "scheduled", remoteId: result.id };
    }
    const actual = result.status?.privacyStatus;
    return {
      status: "done",
      remoteId: result.id,
      note:
        actual && actual !== post.privacy
          ? `YouTube đã đặt video ở chế độ "${actual}", khác với lựa chọn của bạn.`
          : undefined,
    };
  }

  async check(post: Post, now: number): Promise<Outcome | null> {
    if (post.status !== "scheduled" || !post.remoteId || post.publishAt === null) return null;
    if (now < post.publishAt) return null;
    const privacy = await getYouTubePrivacy(await this.getToken(), post.remoteId);
    if (privacy === "public") return { status: "done" };
    if (privacy === null) return { status: "failed", error: "Video không còn trên YouTube." };
    if (now - post.publishAt > PUBLISH_DEADLINE_MS) {
      return { status: "failed", error: "Đã quá giờ hẹn một ngày nhưng video chưa công khai." };
    }
    return null;
  }
}
