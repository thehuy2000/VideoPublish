/**
 * Tính giờ đăng cho nhiều video: mỗi ngày một lượt qua các giờ đã chọn, bắt đầu từ startDate.
 * Bỏ qua những giờ đã qua.
 * @param startDate dạng "2026-12-26", theo giờ của máy
 * @param times dạng "19:00"
 */
export function spreadSlots(count: number, startDate: string, times: string[], now: number): number[] {
  const sortedTimes = [...new Set(times)].sort();
  const [year, month, day] = startDate.split("-").map(Number) as [number, number, number];
  if (sortedTimes.length === 0 || Number.isNaN(new Date(year, month - 1, day).getTime())) return [];

  const slots: number[] = [];
  const today = new Date(now);
  const start = new Date(year, month - 1, day);
  const first = start < today ? today : start;
  for (let offset = 0; slots.length < count; offset++) {
    for (const time of sortedTimes) {
      const [hour, minute] = time.split(":").map(Number) as [number, number];
      const slot = new Date(first.getFullYear(), first.getMonth(), first.getDate() + offset, hour, minute);
      if (slot.getTime() > now && slots.length < count) slots.push(slot.getTime());
    }
  }
  return slots;
}
