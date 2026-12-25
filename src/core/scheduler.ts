import type { Outcome, Publisher } from "../platforms/publisher.ts";
import { ApiError, isRetryable } from "./errors.ts";
import { LoginRequiredError } from "./oauth.ts";
import type { Store } from "./store.ts";
import type { Platform, Post, PostEdit } from "./types.ts";

const TICK_MS = 10_000;
/** Hai nhịp cách nhau xa hơn mức này nghĩa là máy vừa ngủ dậy. */
const SLEEP_GAP_MS = 2 * 60_000;
/** Trễ hơn mức này vì ứng dụng không chạy thì hỏi lại người dùng thay vì tự đăng. */
const LATE_GRACE_MS = 10 * 60_000;
const CHECK_INTERVAL_MS = 60_000;
const RETRY_DELAYS_MS = [1, 2, 5, 15, 30, 60, 60, 60].map((minutes) => minutes * 60_000);
const LIMIT_DELAY_MS = 60 * 60_000;
/** Hết lượt trong ngày: chờ rồi thử lại, không tính là lỗi của bài. */
const LIMIT_CODES = new Set([
  "quotaExceeded",
  "uploadLimitExceeded",
  "spam_risk_too_many_pending_share",
  // Facebook: ứng dụng, tài khoản hoặc Trang gọi quá nhiều.
  "4",
  "17",
  "32",
  "613",
  "80001",
]);
/** Nền tảng nhận video trước rồi tự công khai đúng giờ. */
const KEEPS_SCHEDULE = new Set<Platform>(["youtube", "facebook"]);
const EDITABLE = new Set<Post["status"]>(["queued", "failed", "missed"]);

export interface SchedulerOptions {
  store: Store;
  publisherFor: (platform: Platform, simulated: boolean) => Publisher;
  onChange?: () => void;
  /** Bài vừa sang trạng thái mới, để hiện thông báo. */
  onStatus?: (post: Post) => void;
  now?: () => number;
}

export class Scheduler {
  private readonly store: Store;
  private readonly now: () => number;
  private readonly running = new Map<number, AbortController>();
  private readonly busyLanes = new Set<string>();
  private readonly progress = new Map<number, number>();
  private readonly work = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private tickAgain = false;
  private stopped = false;
  private liveSince: number;
  private lastTick: number;

  constructor(private readonly options: SchedulerOptions) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
    this.liveSince = this.lastTick = this.now();
    // Bài đang tải khi ứng dụng tắt đột ngột: đưa lại vào hàng, dữ liệu resume giúp tải tiếp.
    for (const post of this.store.duePosts(["uploading"], Number.MAX_SAFE_INTEGER)) {
      this.store.updatePost(post.id, { status: "queued", nextRunAt: 0 });
    }
  }

  start(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  /** Dừng và chờ các lượt tải nhả file. Bài đang tải sẽ được tải tiếp ở lần mở sau. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    for (const controller of this.running.values()) controller.abort();
    await Promise.allSettled(this.work);
  }

  get isUploading(): boolean {
    return this.running.size > 0;
  }

  progressOf(id: number): number | undefined {
    return this.progress.get(id);
  }

  async tick(): Promise<void> {
    if (this.stopped) return;
    if (this.ticking) {
      this.tickAgain = true;
      return;
    }
    this.ticking = true;
    try {
      do {
        this.tickAgain = false;
        await this.runDuePosts();
      } while (this.tickAgain && !this.stopped);
    } finally {
      this.ticking = false;
    }
  }

  /** Chờ mọi việc đang chạy xong. Dùng cho kiểm thử. */
  async idle(): Promise<void> {
    while (this.work.size > 0 || this.ticking) {
      await Promise.allSettled(this.work);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  retry(id: number): void {
    this.requeue(id, {});
  }

  publishNow(id: number): void {
    const post = this.editable(id);
    if (post.publishAt === null) return this.requeue(id, {});
    // Bài hẹn giờ vốn để công khai, nên đăng ngay cũng là công khai.
    this.requeue(id, {
      publishAt: null,
      privacy: "public",
      resume: post.platform === "youtube" ? null : post.resume,
    });
  }

  edit(id: number, changes: PostEdit): void {
    const post = this.editable(id);
    // Phiên tải YouTube cũ đã gắn với nội dung cũ, nên phải bắt đầu phiên mới.
    this.requeue(id, { ...changes, resume: post.platform === "youtube" ? null : post.resume });
  }

  markDone(id: number): void {
    if (this.store.getPost(id)?.status !== "waiting_user") return;
    this.store.updatePost(id, { status: "done" });
    this.options.onChange?.();
  }

  remove(id: number): void {
    this.running.get(id)?.abort();
    this.store.removePost(id);
    this.options.onChange?.();
  }

  private editable(id: number): Post {
    const post = this.store.getPost(id);
    // Bài TikTok bị từ chối thì gửi lại được; video đã có trên nơi khác thì gửi lại sẽ bị trùng.
    const isOnline = post && post.platform !== "tiktok" && post.remoteId !== null;
    if (!post || !EDITABLE.has(post.status) || isOnline) {
      throw new Error("Bài này đã tải lên nên không sửa ở đây được nữa.");
    }
    return post;
  }

  private requeue(id: number, changes: Partial<Post>): void {
    this.editable(id);
    this.store.updatePost(id, { ...changes, status: "queued", attempts: 0, nextRunAt: 0, error: null, note: null, remoteId: null });
    this.options.onChange?.();
    void this.tick();
  }

  private async runDuePosts(): Promise<void> {
    const now = this.now();
    if (now - this.lastTick > SLEEP_GAP_MS) this.liveSince = now;
    this.lastTick = now;

    const ready = new Map<string, boolean>();
    for (const post of this.store.duePosts(["queued", "processing", "scheduled", "waiting_user"], now)) {
      if (this.stopped) return;
      const lane = `${post.platform}:${post.simulated}`;
      const publisher = this.options.publisherFor(post.platform, post.simulated);
      if (!ready.has(lane)) ready.set(lane, await publisher.isReady());
      const isReady = ready.get(lane)!;

      if (post.status !== "queued") {
        if (isReady) this.launch(this.check(post, publisher));
      } else if (this.isMissed(post, now, isReady)) {
        this.update(post, { status: "missed" });
      } else if (isReady && !this.busyLanes.has(lane) && isTimeToUpload(post, now)) {
        this.busyLanes.add(lane);
        this.launch(
          this.publish(post, publisher).finally(() => {
            this.busyLanes.delete(lane);
            void this.tick();
          }),
        );
      }
    }
  }

  private isMissed(post: Post, now: number, isReady: boolean): boolean {
    if (post.publishAt === null) return false;
    // Nơi tự giữ lịch sẽ đăng ngay nếu giờ hẹn đã qua, nên không tự gửi nữa, trừ khi đang tải dở
    // và chỉ trễ một chút.
    if (KEEPS_SCHEDULE.has(post.platform)) {
      return post.publishAt + (post.resume ? LATE_GRACE_MS : 0) <= now;
    }
    const waitedFrom = isReady ? this.liveSince : now;
    return post.publishAt + LATE_GRACE_MS < waitedFrom;
  }

  private launch(task: Promise<void>): void {
    this.work.add(task);
    void task.finally(() => this.work.delete(task));
  }

  private async publish(post: Post, publisher: Publisher): Promise<void> {
    const controller = new AbortController();
    this.running.set(post.id, controller);
    this.progress.set(post.id, 0);
    this.update(post, { status: "uploading", error: null });
    try {
      const outcome = await publisher.publish(post, {
        signal: controller.signal,
        onProgress: (sent, total) => {
          this.progress.set(post.id, sent / total);
          this.options.onChange?.();
        },
        saveResume: (resume) => this.store.updatePost(post.id, { resume }),
      });
      this.applyOutcome(post, outcome);
    } catch (error) {
      if (!controller.signal.aborted) this.update(post, this.afterError(post, error));
    } finally {
      this.running.delete(post.id);
      this.progress.delete(post.id);
    }
  }

  private async check(post: Post, publisher: Publisher): Promise<void> {
    // Đặt lần kiểm tra kế tiếp trước, để nhịp sau không gọi trùng.
    const waitsForPublishTime = post.status === "scheduled" && (post.publishAt ?? 0) > this.now();
    const nextRunAt = waitsForPublishTime ? post.publishAt! : this.now() + CHECK_INTERVAL_MS;
    this.store.updatePost(post.id, { nextRunAt });
    try {
      const outcome = await publisher.check(post, this.now());
      // Người dùng có thể đã xóa bài hoặc đánh dấu xong trong lúc chờ.
      if (outcome && this.store.getPost(post.id)?.status === post.status) {
        this.applyOutcome(post, outcome);
      }
    } catch (error) {
      // Bài đã lên nền tảng rồi, lỗi khi hỏi trạng thái chỉ cần hỏi lại sau.
      if (this.store.getPost(post.id)) this.store.updatePost(post.id, { note: messageOf(error) });
      this.options.onChange?.();
    }
  }

  private applyOutcome(post: Post, outcome: Outcome): void {
    this.update(post, {
      status: outcome.status,
      remoteId: outcome.remoteId ?? post.remoteId,
      note: outcome.note ?? null,
      error: outcome.error ?? null,
      nextRunAt: 0,
      resume: null,
    });
  }

  private afterError(post: Post, error: unknown): Partial<Post> {
    const message = messageOf(error);
    const wait = (ms: number) => this.now() + ms;
    if (error instanceof LoginRequiredError) return { status: "queued", error: message };
    if (error instanceof ApiError && LIMIT_CODES.has(error.code)) {
      return { status: "queued", error: message, nextRunAt: wait(LIMIT_DELAY_MS) };
    }
    const delay = RETRY_DELAYS_MS[post.attempts];
    if (isRetryable(error) && delay !== undefined) {
      const attempts = post.attempts + 1;
      return { status: "queued", error: message, attempts, nextRunAt: wait(delay) };
    }
    return { status: "failed", error: message };
  }

  private update(post: Post, changes: Partial<Post>): void {
    this.store.updatePost(post.id, changes);
    const updated = this.store.getPost(post.id);
    if (updated && updated.status !== post.status) this.options.onStatus?.(updated);
    this.options.onChange?.();
  }
}

/** Nơi tự giữ lịch thì tải lên càng sớm càng tốt. TikTok không có hẹn giờ nên phải chờ. */
function isTimeToUpload(post: Post, now: number): boolean {
  return KEEPS_SCHEDULE.has(post.platform) || post.publishAt === null || post.publishAt <= now;
}

function messageOf(error: unknown): string {
  if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
    return "Không tìm thấy file video. File đã bị xóa hoặc chuyển chỗ.";
  }
  if (error instanceof TypeError && error.message === "fetch failed") return "Mất kết nối mạng.";
  return error instanceof Error ? error.message : String(error);
}
