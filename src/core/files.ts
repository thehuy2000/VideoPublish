import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";

/** Mở file để tải lên mà không đọc hết vào bộ nhớ. */
export async function openVideo(path: string): Promise<Blob> {
  // openAsBlob báo lỗi chung chung khi thiếu file, còn stat trả về mã ENOENT.
  const { size } = await stat(path);
  if (size === 0) throw new Error("File video rỗng.");
  return openAsBlob(path);
}
