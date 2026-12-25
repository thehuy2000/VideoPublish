import { existsSync } from "node:fs";
import { openInBrowser } from "../src/core/oauth.ts";

export function requireEnv(...names: string[]): string[] {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`Thiếu ${missing.join(", ")} trong file .env. Xem docs/dang-ky-ung-dung.md.`);
  }
  return names.map((name) => process.env[name] as string);
}

export function showLoginUrl(url: string): void {
  console.log(`Đang mở trình duyệt để đăng nhập. Nếu không tự mở, hãy mở địa chỉ này:\n${url}\n`);
  openInBrowser(url);
}

export function showProgress(sent: number, total: number): void {
  console.log(`Đã tải ${Math.round((sent / total) * 100)}%`);
}

/** Đọc "2026-12-26 19:00" theo giờ của máy. */
export function parseLocalTime(text: string): Date {
  const parts = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/)?.slice(1).map(Number);
  if (parts) {
    const [year, month, day, hour, minute] = parts as [number, number, number, number, number];
    const date = new Date(year, month - 1, day, hour, minute);
    // Ngày không có thật, như 31/02, bị Date đẩy sang ngày khác.
    if (date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour && minute < 60) {
      return date;
    }
  }
  throw new Error(`Giờ hẹn "${text}" chưa đúng. Viết theo dạng "2026-12-26 19:00".`);
}

export function run(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(`\nLỗi: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
