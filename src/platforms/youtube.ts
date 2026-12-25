import { ApiError, isRetryable, sleep } from "../core/errors.ts";
import { openVideo } from "../core/files.ts";
import type { OAuthProvider } from "../core/oauth.ts";
import { validateYouTubeVideo, type YouTubeVideo } from "../core/validation.ts";

const API_URL = "https://www.googleapis.com/youtube/v3";
const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos";
/** Mỗi phần phải là bội số của 256 KB, trừ phần cuối. */
const CHUNK_SIZE = 32 * 1024 * 1024;
const MAX_FAILURES_IN_A_ROW = 6;

export interface UploadOptions {
  onProgress?: (sent: number, total: number) => void;
  uploadUrl?: string;
  chunkSize?: number;
  retryDelayMs?: number;
  signal?: AbortSignal;
  /** Địa chỉ phiên của lần tải dở trước đó, để tải tiếp thay vì tạo video mới. */
  sessionUrl?: string;
  /** Được gọi trước khi gửi dữ liệu, để lưu lại địa chỉ phiên. */
  onSession?: (sessionUrl: string) => void;
}

/** Token cố định, hoặc hàm lấy token mới vì file lớn có thể tải lâu hơn hạn của token. */
export type TokenSource = string | (() => Promise<string>);

export interface YouTubeResult {
  id: string;
  status?: { privacyStatus?: string; publishAt?: string; uploadStatus?: string };
}

export function youtubeProvider(clientId: string, clientSecret: string): OAuthProvider {
  return {
    name: "YouTube",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    clientIdParam: "client_id",
    clientId,
    clientSecret,
    scopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      // Để hiện tên kênh đang kết nối và xác nhận video hẹn giờ đã công khai.
      "https://www.googleapis.com/auth/youtube.readonly",
    ],
    scopeSeparator: " ",
    challengeEncoding: "base64url",
    redirectPort: 0,
  };
}

export async function uploadToYouTube(
  tokenSource: TokenSource,
  video: YouTubeVideo,
  options: UploadOptions = {},
): Promise<YouTubeResult> {
  const { chunkSize = CHUNK_SIZE, retryDelayMs = 1000, signal } = options;
  const getToken = async () => (typeof tokenSource === "string" ? tokenSource : tokenSource());
  const file = await openVideo(video.file);

  let offset = 0;
  let sessionUrl = options.sessionUrl;
  if (sessionUrl) {
    try {
      const state = await queryUploadState(await getToken(), sessionUrl, file.size, signal);
      if ("result" in state) return state.result;
      offset = state.nextOffset;
    } catch (error) {
      if (!(error instanceof ApiError && [404, 410].includes(error.status))) throw error;
      sessionUrl = undefined; // Phiên cũ đã hết hạn, bắt đầu lại.
    }
  }
  if (!sessionUrl) {
    const problems = validateYouTubeVideo(video);
    if (problems.length > 0) throw new Error(problems.join(" "));
    sessionUrl = await startSession(await getToken(), video, file.size, options.uploadUrl, signal);
    options.onSession?.(sessionUrl);
  }

  let failures = 0;
  while (true) {
    options.onProgress?.(offset, file.size);
    const previousOffset = offset;
    try {
      const end = Math.min(offset + chunkSize, file.size);
      const response = await fetch(sessionUrl, {
        method: "PUT",
        redirect: "manual",
        signal,
        headers: {
          Authorization: `Bearer ${await getToken()}`,
          "Content-Type": "application/octet-stream",
          "Content-Range": `bytes ${offset}-${end - 1}/${file.size}`,
        },
        body: file.slice(offset, end),
      });
      const state = await readUploadState(response);
      if ("result" in state) {
        options.onProgress?.(file.size, file.size);
        return state.result;
      }
      offset = state.nextOffset;
      failures = offset > previousOffset ? 0 : failures + 1;
      if (failures >= MAX_FAILURES_IN_A_ROW) throw new Error("YouTube: tải lên không tiến triển.");
    } catch (error) {
      if (!isRetryable(error) || ++failures >= MAX_FAILURES_IN_A_ROW) throw error;
      await sleep(retryDelayMs * 2 ** (failures - 1));
      signal?.throwIfAborted();
      // Hỏi YouTube đã nhận đến đâu, để gửi tiếp mà không tạo video trùng.
      try {
        const state = await queryUploadState(await getToken(), sessionUrl, file.size, signal);
        if ("result" in state) return state.result;
        offset = state.nextOffset;
      } catch (queryError) {
        if (!isRetryable(queryError)) throw queryError;
      }
    }
  }
}

export async function getYouTubeChannel(accessToken: string, apiUrl = API_URL): Promise<string> {
  const { items } = await getJson<{ items?: { snippet: { title: string } }[] }>(
    accessToken,
    `${apiUrl}/channels?part=snippet&mine=true`,
  );
  const title = items?.[0]?.snippet.title;
  if (!title) throw new Error("Tài khoản Google này chưa có kênh YouTube.");
  return title;
}

/** Trả về null nếu video không còn trên YouTube. */
export async function getYouTubePrivacy(
  accessToken: string,
  id: string,
  apiUrl = API_URL,
): Promise<string | null> {
  const { items } = await getJson<{ items?: { status: { privacyStatus: string } }[] }>(
    accessToken,
    `${apiUrl}/videos?part=status&id=${encodeURIComponent(id)}`,
  );
  return items?.[0]?.status.privacyStatus ?? null;
}

async function getJson<T>(accessToken: string, url: string): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as T;
}

async function startSession(
  accessToken: string,
  video: YouTubeVideo,
  size: number,
  uploadUrl = UPLOAD_URL,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(`${uploadUrl}?uploadType=resumable&part=snippet%2Cstatus`, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": "application/octet-stream",
    },
    body: JSON.stringify({
      snippet: { title: video.title, description: video.description },
      status: {
        privacyStatus: video.publishAt ? "private" : video.privacy,
        publishAt: video.publishAt?.toISOString(),
        selfDeclaredMadeForKids: video.madeForKids,
        containsSyntheticMedia: video.syntheticMedia,
      },
    }),
  });
  if (!response.ok) throw await toApiError(response);
  const location = response.headers.get("location");
  if (!location) throw new Error("YouTube: không nhận được địa chỉ tải lên.");
  return location;
}

type UploadState = { nextOffset: number } | { result: YouTubeResult };

async function readUploadState(response: Response): Promise<UploadState> {
  if (response.ok) return { result: (await response.json()) as YouTubeResult };
  if (response.status === 308) {
    await response.body?.cancel();
    const last = response.headers.get("range")?.match(/-(\d+)$/)?.[1];
    return { nextOffset: last === undefined ? 0 : Number(last) + 1 };
  }
  throw await toApiError(response);
}

async function queryUploadState(
  accessToken: string,
  sessionUrl: string,
  size: number,
  signal?: AbortSignal,
): Promise<UploadState> {
  const response = await fetch(sessionUrl, {
    method: "PUT",
    redirect: "manual",
    signal,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Range": `bytes */${size}` },
  });
  return readUploadState(response);
}

async function toApiError(response: Response): Promise<ApiError> {
  const text = await response.text();
  try {
    const { error } = JSON.parse(text) as {
      error: { message?: string; errors?: { reason?: string }[] };
    };
    return new ApiError(
      "YouTube",
      response.status,
      error.errors?.[0]?.reason ?? "error",
      error.message ?? "lỗi không rõ",
    );
  } catch {
    return new ApiError("YouTube", response.status, "error", text.slice(0, 200) || "lỗi không rõ");
  }
}
