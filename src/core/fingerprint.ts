import { createHash } from "node:crypto";
import { open } from "node:fs/promises";

const SAMPLE_SIZE = 1024 * 1024;

/** Dấu vân tay từ kích thước, phần đầu và phần cuối file. Đủ để nhận ra file trùng mà không đọc hết. */
export async function fingerprint(path: string): Promise<string> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const hash = createHash("sha256").update(`${size}:`);
    for (const position of [0, Math.max(0, size - SAMPLE_SIZE)]) {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(SAMPLE_SIZE), 0, SAMPLE_SIZE, position);
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    await file.close();
  }
}
