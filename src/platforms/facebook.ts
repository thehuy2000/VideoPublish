import { ApiError, isRetryable, sleep } from "../core/errors.ts";
import { openVideo } from "../core/files.ts";

const VERSION = "v26.0";
const GRAPH_URL = `https://graph.facebook.com/${VERSION}`;
const VIDEO_URL = `https://graph-video.facebook.com/${VERSION}`;
const MAX_FAILURES_IN_A_ROW = 6;

const REQUIRED_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"];
/** business_management để thấy cả những Trang thuộc một tài khoản doanh nghiệp. */
const SCOPES = [...REQUIRED_SCOPES, "business_management"];
/** Trang Facebook dành cho ứng dụng máy tính: token nằm trong phần sau dấu # của địa chỉ. */
export const FACEBOOK_REDIRECT_URI = "https://www.facebook.com/connect/login_success.html";

export interface FacebookPage {
  id: string;
  name: string;
  token: string;
}

/** Trạng thái lần tải dở. Tải theo phiên nên tiếp tục được sau khi mở lại ứng dụng. */
export interface FacebookUpload {
  sessionId: string;
  videoId: string;
  start: number;
  end: number;
}

export interface FacebookVideoState {
  published: boolean;
  scheduled: boolean;
  /** "processing", "ready", "error"… */
  encoding: string;
}

export interface FacebookOptions {
  graphUrl?: string;
  videoUrl?: string;
  retryDelayMs?: number;
  signal?: AbortSignal;
  onProgress?: (sent: number, total: number) => void;
  onUpload?: (upload: FacebookUpload) => void;
}

export function facebookLoginUrl(appId: string, state: string): string {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: FACEBOOK_REDIRECT_URI,
    response_type: "token",
    scope: SCOPES.join(","),
    state,
  });
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${params}`;
}

/** Đọc địa chỉ trả về sau khi đăng nhập. null nếu đây chưa phải trang kết thúc. */
export function readLoginRedirect(address: string, state: string): string | null {
  const url = new URL(address);
  if (`${url.origin}${url.pathname}` !== FACEBOOK_REDIRECT_URI) return null;
  const values = new URLSearchParams(`${url.search.slice(1)}&${url.hash.slice(1)}`);
  if (values.get("error")) throw new Error("Facebook: bạn đã từ chối đăng nhập.");
  const token = values.get("access_token");
  if (!token) return null;
  if (values.get("state") !== state) throw new Error("Facebook: phản hồi đăng nhập không hợp lệ.");
  return token;
}

/** Đổi token đăng nhập ngắn hạn lấy token của từng Trang, loại không có ngày hết hạn. */
export async function getFacebookPages(
  appId: string,
  appSecret: string,
  loginToken: string,
  graphUrl = GRAPH_URL,
): Promise<FacebookPage[]> {
  const { access_token: userToken } = await call<{ access_token: string }>(
    `${graphUrl}/oauth/access_token?${new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: loginToken,
    })}`,
  );
  const { data: permissions } = await call<{ data: { permission: string; status: string }[] }>(
    `${graphUrl}/me/permissions`,
    userToken,
  );
  const granted = new Set(
    permissions.filter(({ status }) => status === "granted").map(({ permission }) => permission),
  );
  const missing = REQUIRED_SCOPES.filter((scope) => !granted.has(scope));
  if (missing.length > 0) {
    throw new Error(`Facebook: bạn chưa cấp quyền ${missing.join(", ")}. Đăng nhập lại và đồng ý.`);
  }

  const { data } = await call<{
    data: { id: string; name: string; access_token?: string; tasks?: string[] }[];
  }>(`${graphUrl}/me/accounts?fields=id,name,access_token,tasks&limit=100`, userToken);
  const pages = data.flatMap(({ id, name, access_token: token, tasks }) =>
    token && tasks?.includes("CREATE_CONTENT") ? [{ id, name, token }] : [],
  );
  if (pages.length === 0) {
    throw new Error("Facebook: không thấy Trang nào mà bạn được quyền đăng bài.");
  }
  return pages;
}

/** Tải hết dữ liệu video lên nhưng chưa đăng. Gọi publishFacebookVideo để đăng. */
export async function uploadFacebookVideo(
  page: FacebookPage,
  path: string,
  previous: FacebookUpload | null,
  options: FacebookOptions = {},
): Promise<FacebookUpload> {
  const { videoUrl = VIDEO_URL, retryDelayMs = 1000, signal } = options;
  const endpoint = `${videoUrl}/${page.id}/videos`;
  const file = await openVideo(path);

  const begin = async (): Promise<FacebookUpload> => {
    const reply = await post<StartReply>(
      endpoint,
      page.token,
      { upload_phase: "start", file_size: String(file.size) },
      signal,
    );
    const started = {
      sessionId: reply.upload_session_id,
      videoId: reply.video_id,
      start: Number(reply.start_offset),
      end: Number(reply.end_offset),
    };
    options.onUpload?.(started);
    return started;
  };

  let upload = previous ?? (await begin());
  let resuming = previous !== null;
  let failures = 0;
  while (upload.start !== upload.end) {
    options.onProgress?.(upload.start, file.size);
    try {
      const reply = await post<OffsetReply>(
        endpoint,
        page.token,
        {
          upload_phase: "transfer",
          upload_session_id: upload.sessionId,
          start_offset: String(upload.start),
          video_file_chunk: file.slice(upload.start, upload.end),
        },
        signal,
      );
      upload = { ...upload, start: Number(reply.start_offset), end: Number(reply.end_offset) };
      failures = 0;
      resuming = false;
      options.onUpload?.(upload);
    } catch (error) {
      if (error instanceof WrongOffsetError && ++failures < MAX_FAILURES_IN_A_ROW) {
        // Facebook đã nhận phần này ở lần gửi trước mà phản hồi bị mất: đi tiếp từ chỗ họ báo.
        upload = { ...upload, start: error.start, end: error.end };
      } else if (isRetryable(error) && ++failures < MAX_FAILURES_IN_A_ROW) {
        await sleep(retryDelayMs * 2 ** (failures - 1));
        signal?.throwIfAborted();
      } else if (resuming && error instanceof ApiError && error.code !== "190" && !isRetryable(error)) {
        resuming = false; // Phiên cũ đã hết hạn. Chưa đăng gì nên tải lại từ đầu là an toàn.
        upload = await begin();
      } else {
        throw error;
      }
    }
  }
  options.onProgress?.(file.size, file.size);
  return upload;
}

/** @param publishAt giờ Facebook tự đăng, hoặc null để đăng ngay */
export async function publishFacebookVideo(
  page: FacebookPage,
  upload: FacebookUpload,
  description: string,
  publishAt: number | null,
  { videoUrl = VIDEO_URL, signal }: FacebookOptions = {},
): Promise<void> {
  const reply = await post<{ success?: boolean }>(
    `${videoUrl}/${page.id}/videos`,
    page.token,
    {
      upload_phase: "finish",
      upload_session_id: upload.sessionId,
      description,
      published: String(publishAt === null),
      ...(publishAt !== null && { scheduled_publish_time: String(Math.floor(publishAt / 1000)) }),
    },
    signal,
  );
  if (!reply.success) throw new Error("Facebook không xác nhận đã nhận video.");
}

/** Trả về null nếu video không còn trên Facebook. */
export async function getFacebookVideo(
  token: string,
  videoId: string,
  graphUrl = GRAPH_URL,
): Promise<FacebookVideoState | null> {
  try {
    const video = await call<{
      published?: boolean;
      scheduled_publish_time?: string | number;
      status?: { video_status?: string };
    }>(`${graphUrl}/${videoId}?fields=published,scheduled_publish_time,status`, token);
    return {
      published: video.published === true,
      scheduled: Boolean(video.scheduled_publish_time),
      encoding: video.status?.video_status ?? "",
    };
  } catch (error) {
    // Mã 100 với mã phụ 33: đối tượng không tồn tại.
    if (error instanceof ApiError && error.code === "100/33") return null;
    throw error;
  }
}

interface OffsetReply {
  start_offset: string;
  end_offset: string;
}
interface StartReply extends OffsetReply {
  upload_session_id: string;
  video_id: string;
}

class WrongOffsetError extends Error {
  constructor(
    readonly start: number,
    readonly end: number,
  ) {
    super("Facebook: sai vị trí tải lên.");
  }
}

function post<T>(
  url: string,
  token: string,
  fields: Record<string, string | Blob>,
  signal?: AbortSignal,
): Promise<T> {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value === "string") body.append(name, value);
    else body.append(name, value, "chunk");
  }
  return call<T>(url, token, { method: "POST", body, signal });
}

async function call<T>(url: string, token?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const text = await response.text();
  let body: { error?: GraphError } & T;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError("Facebook", response.status, "invalid_response", text.slice(0, 200));
  }
  if (response.ok && !body.error) return body;

  const { code, error_subcode: subcode, error_data: data, ...error } = body.error ?? {};
  if (data?.start_offset !== undefined && data.end_offset !== undefined) {
    throw new WrongOffsetError(Number(data.start_offset), Number(data.end_offset));
  }
  throw new ApiError(
    "Facebook",
    response.status,
    [code ?? "error", ...(code === 100 && subcode ? [subcode] : [])].join("/"),
    error.error_user_msg ?? error.message ?? "lỗi không rõ",
    error.is_transient,
  );
}

interface GraphError {
  code?: number;
  error_subcode?: number;
  message?: string;
  error_user_msg?: string;
  is_transient?: boolean;
  error_data?: { start_offset?: string | number; end_offset?: string | number };
}
