import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Thời điểm hết hạn của access token, tính bằng mili giây. */
  expiresAt: number;
}

export interface TokenStore {
  load(): Promise<Tokens | null>;
  save(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Lưu token ra file chỉ chủ máy đọc được. Chỉ dùng cho giai đoạn thử API;
 * bản Electron sẽ thay bằng kho khóa của hệ điều hành.
 */
export function fileTokenStore(name: string, dir = ".secrets"): TokenStore {
  const path = join(dir, `${name}.json`);
  return {
    async load() {
      try {
        return JSON.parse(await readFile(path, "utf8")) as Tokens;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async save(tokens) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(path, JSON.stringify(tokens, null, 2), { mode: 0o600 });
      await chmod(path, 0o600);
    },
    async clear() {
      await rm(path, { force: true });
    },
  };
}
