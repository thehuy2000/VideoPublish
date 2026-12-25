/** Lỗi trả về từ YouTube hoặc TikTok, giữ lại mã để giao diện giải thích cho người dùng. */
export class ApiError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    readonly code: string,
    message: string,
    /** Nền tảng báo đây là lỗi tạm thời dù mã HTTP không phải 5xx. */
    readonly transient = false,
  ) {
    super(`${service}: ${message} (${code}, HTTP ${status})`);
    this.name = "ApiError";
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lỗi tạm thời: mất kết nối (fetch ném TypeError), máy chủ lỗi hoặc gọi quá nhanh. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof ApiError) return error.transient || error.status >= 500 || error.status === 429;
  return error instanceof TypeError && error.message === "fetch failed";
}
