import { app } from "electron";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Tham số khi hệ điều hành tự mở: chỉ hiện ở khay, không bật cửa sổ. */
export const HIDDEN_FLAG = "--hidden";

const linuxEntry = () =>
  join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autostart", "video-publish.desktop");

export function getOpenAtLogin(): boolean {
  if (process.platform === "linux") return existsSync(linuxEntry());
  return app.getLoginItemSettings({ args: [HIDDEN_FLAG] }).openAtLogin;
}

export async function setOpenAtLogin(on: boolean): Promise<void> {
  if (!app.isPackaged) throw new Error("Chỉ bật được ở bản đã cài đặt.");
  if (process.platform !== "linux") {
    app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_FLAG] });
    return;
  }
  const entry = linuxEntry();
  if (!on) return rm(entry, { force: true });
  // Bản AppImage chạy từ thư mục tạm, nên phải trỏ tới chính file AppImage.
  const program = (process.env.APPIMAGE ?? process.execPath).replace(/(["\\$`])/g, "\\$1");
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(
    entry,
    `[Desktop Entry]\nType=Application\nName=Video Publish\nExec="${program}" ${HIDDEN_FLAG}\n`,
  );
}
