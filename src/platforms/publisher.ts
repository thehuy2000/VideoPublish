import type { Post } from "../core/types.ts";

export interface PublishContext {
  signal: AbortSignal;
  onProgress: (sent: number, total: number) => void;
  /** Lưu dữ liệu để tiếp tục nếu ứng dụng tắt giữa chừng. Gọi trước khi gửi dữ liệu video. */
  saveResume: (resume: string | null) => void;
}

export interface Outcome {
  status: "processing" | "scheduled" | "waiting_user" | "done" | "failed" | "missed";
  remoteId?: string;
  note?: string;
  error?: string;
}

export interface Publisher {
  /** Đã có khóa ứng dụng và đã đăng nhập. */
  isReady(): Promise<boolean>;
  publish(post: Post, context: PublishContext): Promise<Outcome>;
  /** Hỏi nền tảng về bài đã tải lên. null = chưa có gì mới. */
  check(post: Post, now: number): Promise<Outcome | null>;
}
