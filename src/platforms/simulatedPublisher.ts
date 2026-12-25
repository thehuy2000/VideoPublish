import { stat } from "node:fs/promises";
import { sleep } from "../core/errors.ts";
import type { Post } from "../core/types.ts";
import type { Outcome, PublishContext, Publisher } from "./publisher.ts";

const STEPS = 20;

/** Giả lập việc đăng để dùng thử ứng dụng khi chưa có khóa API. Không gửi gì lên mạng. */
export class SimulatedPublisher implements Publisher {
  constructor(private readonly stepMs = 200) {}

  async isReady(): Promise<boolean> {
    return true;
  }

  async publish(post: Post, { signal, onProgress }: PublishContext): Promise<Outcome> {
    const { size } = await stat(post.file);
    for (let step = 0; step <= STEPS; step++) {
      signal.throwIfAborted();
      onProgress((size * step) / STEPS, size);
      await sleep(this.stepMs);
    }
    if (post.platform === "tiktok") return { status: "waiting_user" };
    return { status: post.publishAt === null ? "done" : "scheduled" };
  }

  async check(post: Post, now: number): Promise<Outcome | null> {
    if (post.status === "scheduled" && post.publishAt !== null && now >= post.publishAt) {
      return { status: "done" };
    }
    return null;
  }
}
