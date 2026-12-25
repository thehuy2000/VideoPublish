import { extname } from "node:path";
import { ApiError, isRetryable, sleep } from "../core/errors.ts";
import { openVideo } from "../core/files.ts";
import type { OAuthProvider } from "../core/oauth.ts";
import { VIDEO_TYPES } from "../core/validation.ts";

const API_URL = "https://open.tiktokapis.com/v2";
const MB = 1_000_000;
/** File đến 64 MB gửi một lần; lớn hơn thì chia phần 32 MB, phần cuối nhận cả phần dư. */
const SINGLE_CHUNK_LIMIT = 64 * MB;
const CHUNK_SIZE = 32 * MB;
const MAX_FILE_SIZE = 4000 * MB;
const MAX_ATTEMPTS = 5;

export const TIKTOK_REDIRECT_PORT = 3455;

export interface ChunkPlan {
  chunkSize: number;
  chunkCount: number;
}

export interface TikTokOptions {
  onProgress?: (sent: number, total: number) => void;
  apiUrl?: string;
  retryDelayMs?: number;
  signal?: AbortSignal;
  /** Được gọi trước khi gửi dữ liệu, để lưu lại mã lần gửi. */
  onPublishId?: (publishId: string) => void;
}

export interface TikTokStatus {
  status: string;
  failReason?: string;
  publicPostIds: string[];
}

export function tiktokProvider(clientKey: string, clientSecret: string): OAuthProvider {
  return {
    name: "TikTok",
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    clientIdParam: "client_key",
    clientId: clientKey,
    clientSecret,
    scopes: ["user.info.basic", "video.upload"],
    scopeSeparator: ",",
    challengeEncoding: "hex",
    redirectPort: TIKTOK_REDIRECT_PORT,
  };
}

export function planChunks(size: number): ChunkPlan {
  if (size <= SINGLE_CHUNK_LIMIT) return { chunkSize: size, chunkCount: 1 };
  return { chunkSize: CHUNK_SIZE, chunkCount: Math.floor(size / CHUNK_SIZE) };
}

/** Gửi video vào hộp thư TikTok dạng bản nháp. API này không nhận mô tả. */
export async function uploadTikTokDraft(
  accessToken: string,
  path: string,
  options: TikTokOptions = {},
): Promise<string> {
  const mimeType = VIDEO_TYPES[extname(path).toLowerCase()];
  if (!mimeType) throw new Error("TikTok chỉ nhận file .mp4, .mov hoặc .webm.");
  const file = await openVideo(path);
  if (file.size > MAX_FILE_SIZE) throw new Error("TikTok chỉ nhận file đến 4 GB.");

  const { chunkSize, chunkCount } = planChunks(file.size);
  const { publish_id: publishId, upload_url: uploadUrl } = await callApi<{
    publish_id: string;
    upload_url: string;
  }>(accessToken, "/post/publish/inbox/video/init/", options, {
    source_info: {
      source: "FILE_UPLOAD",
      video_size: file.size,
      chunk_size: chunkSize,
      total_chunk_count: chunkCount,
    },
  });

  options.onPublishId?.(publishId);
  options.onProgress?.(0, file.size);
  for (let index = 0; index < chunkCount; index++) {
    const start = index * chunkSize;
    const end = index === chunkCount - 1 ? file.size : start + chunkSize;
    await putChunk(uploadUrl, file, start, end, mimeType, options);
    options.onProgress?.(end, file.size);
  }
  return publishId;
}

async function putChunk(
  uploadUrl: string,
  file: Blob,
  start: number,
  end: number,
  mimeType: string,
  { retryDelayMs = 1000, signal }: TikTokOptions,
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(uploadUrl, {
        method: "PUT",
        signal,
        headers: {
          "Content-Type": mimeType,
          "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
        },
        body: file.slice(start, end),
      });
      const text = await response.text();
      if (response.ok) return;
      throw new ApiError(
        "TikTok",
        response.status,
        "upload_failed",
        text.slice(0, 200) || "tải video lên không thành công",
      );
    } catch (error) {
      if (!isRetryable(error) || attempt >= MAX_ATTEMPTS) throw error;
      await sleep(retryDelayMs * 2 ** (attempt - 1));
      signal?.throwIfAborted();
    }
  }
}

export async function getTikTokName(
  accessToken: string,
  options: TikTokOptions = {},
): Promise<string> {
  const data = await callApi<{ user: { display_name: string } }>(
    accessToken,
    "/user/info/?fields=open_id,display_name",
    options,
  );
  return data.user.display_name;
}

export async function getTikTokStatus(
  accessToken: string,
  publishId: string,
  options: TikTokOptions = {},
): Promise<TikTokStatus> {
  const data = await callApi<{
    status: string;
    fail_reason?: string;
    // Tên trường viết sai chính tả ngay trong API của TikTok.
    publicaly_available_post_id?: (string | number)[];
  }>(accessToken, "/post/publish/status/fetch/", options, { publish_id: publishId });
  return {
    status: data.status,
    failReason: data.fail_reason || undefined,
    publicPostIds: (data.publicaly_available_post_id ?? []).map(String),
  };
}

async function callApi<T>(
  accessToken: string,
  path: string,
  options: TikTokOptions,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${options.apiUrl ?? API_URL}${path}`, {
    method: body ? "POST" : "GET",
    signal: options.signal,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed: { data?: T; error?: { code?: string; message?: string } };
  try {
    // Mã bài đăng là số 64 bit, JSON.parse sẽ làm tròn nếu không chuyển thành chuỗi.
    parsed = JSON.parse(text.replace(/([:[,]\s*)(\d{16,})(?=\s*[,\]}])/g, '$1"$2"'));
  } catch {
    throw new ApiError("TikTok", response.status, "invalid_response", text.slice(0, 200));
  }
  if (!response.ok || parsed.error?.code !== "ok" || !parsed.data) {
    throw new ApiError(
      "TikTok",
      response.status,
      parsed.error?.code ?? "error",
      parsed.error?.message || "lỗi không rõ",
    );
  }
  return parsed.data;
}
