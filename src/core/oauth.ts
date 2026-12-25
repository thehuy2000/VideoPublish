import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiError } from "./errors.ts";
import type { Tokens, TokenStore } from "./tokens.ts";

export interface OAuthProvider {
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  /** Tên tham số chứa mã ứng dụng: Google dùng client_id, TikTok dùng client_key. */
  clientIdParam: "client_id" | "client_key";
  clientId: string;
  clientSecret: string;
  scopes: string[];
  scopeSeparator: " " | ",";
  /** TikTok yêu cầu SHA-256 dạng hex, khác với chuẩn PKCE là base64url. */
  challengeEncoding: "base64url" | "hex";
  /** 0 = cổng ngẫu nhiên. TikTok cần cổng cố định, khớp với redirect URI đã đăng ký. */
  redirectPort: number;
  extraAuthorizeParams?: Record<string, string>;
}

const CALLBACK_PATH = "/callback/";
const LOGIN_TIMEOUT_MS = 5 * 60_000;
const EXPIRY_MARGIN_MS = 5 * 60_000;

export function openInBrowser(url: string): void {
  const [command, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  const child = spawn(command as string, args as string[], { stdio: "ignore", detached: true });
  child.on("error", () => {}); // Địa chỉ đã được in ra, người dùng tự mở được.
  child.unref();
}

/** Mở trình duyệt để đăng nhập, rồi nhận mã trả về qua một máy chủ tạm trên 127.0.0.1. */
export async function login(
  provider: OAuthProvider,
  openUrl: (url: string) => void = openInBrowser,
  signal?: AbortSignal,
): Promise<Tokens> {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest(provider.challengeEncoding);
  const state = randomBytes(16).toString("hex");

  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(provider.redirectPort, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`;

  let timer: NodeJS.Timeout | undefined;
  try {
    const code = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${provider.name}: quá 5 phút chưa đăng nhập xong`)),
        LOGIN_TIMEOUT_MS,
      );
      signal?.addEventListener("abort", () => reject(new Error("Đã hủy đăng nhập.")));
      server.on("request", (request, response) => {
        const url = new URL(request.url ?? "/", redirectUri);
        // Bỏ qua yêu cầu lạ, kể cả yêu cầu sai state do trang web khác gửi tới.
        if (url.pathname !== CALLBACK_PATH || url.searchParams.get("state") !== state) {
          response.writeHead(404).end();
          return;
        }
        const receivedCode = url.searchParams.get("code");
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
        response.end(
          receivedCode
            ? "<p>Đăng nhập xong. Bạn có thể đóng trang này.</p>"
            : "<p>Đăng nhập chưa thành công. Quay lại ứng dụng để xem lỗi.</p>",
        );
        if (receivedCode) resolve(receivedCode);
        else {
          const reason = url.searchParams.get("error_description") ?? url.searchParams.get("error");
          reject(new Error(`${provider.name}: đăng nhập bị từ chối (${reason ?? "không rõ lý do"})`));
        }
      });

      const params = new URLSearchParams({
        [provider.clientIdParam]: provider.clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
        ...provider.extraAuthorizeParams,
      });
      // Giữ nguyên dấu phẩy, và dùng %20 thay cho dấu + giữa các quyền.
      const scope = provider.scopes.map(encodeURIComponent).join(encodeURI(provider.scopeSeparator));
      openUrl(`${provider.authorizeUrl}?${params}&scope=${scope}`);
    });

    return await requestTokens(provider, {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

async function requestTokens(
  provider: OAuthProvider,
  grant: Record<string, string>,
): Promise<Tokens> {
  const response = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      [provider.clientIdParam]: provider.clientId,
      client_secret: provider.clientSecret,
      ...grant,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  // TikTok có thể trả HTTP 200 kèm trường error, nên phải kiểm tra cả hai.
  if (!response.ok || body.error || typeof body.access_token !== "string") {
    throw new ApiError(
      provider.name,
      response.status,
      String(body.error ?? "token_error"),
      String(body.error_description ?? "không lấy được token"),
    );
  }

  const granted = typeof body.scope === "string" ? body.scope.split(/[\s,]+/) : null;
  const missing = granted ? provider.scopes.filter((scope) => !granted.includes(scope)) : [];
  if (missing.length > 0) {
    throw new Error(
      `${provider.name}: bạn chưa cấp quyền ${missing.join(", ")}. Đăng nhập lại và tích đủ các ô quyền.`,
    );
  }

  const refreshToken = (body.refresh_token as string | undefined) ?? grant.refresh_token;
  if (!refreshToken) throw new Error(`${provider.name}: không nhận được refresh token`);
  return {
    accessToken: body.access_token,
    refreshToken,
    expiresAt: Date.now() + Number(body.expires_in) * 1000,
  };
}

/** Chưa đăng nhập, hoặc phiên đăng nhập đã hết hạn và phải đăng nhập lại. */
export class LoginRequiredError extends Error {
  constructor(service: string) {
    super(`${service}: cần đăng nhập lại.`);
    this.name = "LoginRequiredError";
  }
}

/** Trả về access token còn hạn, làm mới nếu cần. Không bao giờ tự mở trình duyệt. */
export async function getSavedAccessToken(
  provider: OAuthProvider,
  store: TokenStore,
): Promise<string> {
  const saved = await store.load();
  if (!saved) throw new LoginRequiredError(provider.name);
  if (saved.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return saved.accessToken;
  try {
    const tokens = await requestTokens(provider, {
      grant_type: "refresh_token",
      refresh_token: saved.refreshToken,
    });
    await store.save(tokens);
    return tokens.accessToken;
  } catch (error) {
    // Refresh token hết hạn hoặc bị thu hồi thì phải đăng nhập lại; lỗi khác thì báo ra.
    if (!(error instanceof ApiError && error.code === "invalid_grant")) throw error;
    await store.clear();
    throw new LoginRequiredError(provider.name);
  }
}

/** Như getSavedAccessToken, nhưng mở trình duyệt để đăng nhập khi cần. */
export async function getAccessToken(
  provider: OAuthProvider,
  store: TokenStore,
  openUrl?: (url: string) => void,
): Promise<string> {
  try {
    return await getSavedAccessToken(provider, store);
  } catch (error) {
    if (!(error instanceof LoginRequiredError)) throw error;
    const tokens = await login(provider, openUrl);
    await store.save(tokens);
    return tokens.accessToken;
  }
}
