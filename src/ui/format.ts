const dateTime = new Intl.DateTimeFormat("vi-VN", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatTime = (time: number) => dateTime.format(time);
export const formatDate = (time: number) => new Intl.DateTimeFormat("vi-VN").format(time);

export function formatSize(bytes: number): string {
  const [value, unit] = bytes >= 1e9 ? [bytes / 1e9, "GB"] : [bytes / 1e6, "MB"];
  return `${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ${unit}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const pad = (value: number) => String(value).padStart(2, "0");
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor(total / 60) % 60];
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

/** Giá trị cho <input type="datetime-local">, theo giờ của máy. */
export function toInputValue(time: number): string {
  const date = new Date(time - new Date(time).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

/** null khi ô trống hoặc đang nhập dở. */
export function fromInputValue(value: string): number | null {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/** Giờ chẵn kế tiếp, cách hiện tại ít nhất một tiếng. */
export function nextHour(now = Date.now()): number {
  const date = new Date(now + 60 * 60_000);
  date.setMinutes(date.getMinutes() === 0 ? 0 : 60, 0, 0);
  return date.getTime();
}
