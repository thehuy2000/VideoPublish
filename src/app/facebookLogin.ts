import { BrowserWindow, session } from "electron";
import { randomBytes } from "node:crypto";
import { facebookLoginUrl, readLoginRedirect } from "../platforms/facebook.ts";

/**
 * Đăng nhập trong cửa sổ riêng, theo cách Meta quy định cho ứng dụng máy tính. Cửa sổ dùng phiên
 * tạm trong bộ nhớ, nên không giữ lại cookie, và ứng dụng không đọc mật khẩu.
 */
export function loginToFacebook(
  appId: string,
  parent: BrowserWindow | null,
  signal: AbortSignal,
  loginUrl = facebookLoginUrl,
): Promise<string> {
  const state = randomBytes(16).toString("hex");
  const window = new BrowserWindow({
    parent: parent ?? undefined,
    width: 640,
    height: 760,
    title: "Đăng nhập Facebook",
    autoHideMenuBar: true,
    webPreferences: {
      session: session.fromPartition(`facebook-login-${state}`),
      sandbox: true,
      contextIsolation: true,
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  return new Promise<string>((resolve, reject) => {
    const finish = (address: string) => {
      try {
        const token = readLoginRedirect(address, state);
        if (token) resolve(token);
      } catch (error) {
        reject(error);
      }
    };
    // Tùy bước cuối là chuyển hướng hay đổi trang, địa chỉ chứa token đến qua sự kiện khác nhau.
    window.webContents.on("will-redirect", ({ url }) => finish(url));
    window.webContents.on("will-navigate", ({ url }) => finish(url));
    window.webContents.on("did-navigate", (_event, url) => finish(url));
    window.webContents.on("did-fail-load", (_event, code, reason, _url, isMainFrame) => {
      const ABORTED = -3; // Trang tự chuyển sang trang khác, không phải lỗi.
      if (isMainFrame && code !== ABORTED) reject(new Error(`Không mở được Facebook (${reason}).`));
    });
    window.on("closed", () => reject(new Error("Đã đóng cửa sổ đăng nhập Facebook.")));
    signal.addEventListener("abort", () => reject(new Error("Đã hủy đăng nhập.")));
    window.loadURL(loginUrl(appId, state)).catch(() => {}); // Lỗi đã được did-fail-load xử lý.
  }).finally(() => {
    if (!window.isDestroyed()) window.destroy();
  });
}
