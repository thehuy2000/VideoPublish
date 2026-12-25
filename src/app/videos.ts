import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Readable } from "node:stream";
import { fingerprint } from "../core/fingerprint.ts";
import type { Store } from "../core/store.ts";
import { VIDEO_TYPES } from "../core/validation.ts";
import type { VideoFile } from "./api.ts";

/** Địa chỉ xem trước có dạng media://video/<dấu vân tay>, để giao diện không đọc được file khác. */
export const MEDIA_SCHEME = "media";

export class Videos {
  private readonly previews = new Map<string, string>();

  constructor(private readonly store: Store) {}

  /** Đọc thông tin các video. Thư mục thì lấy mọi video bên trong. */
  async read(paths: string[]): Promise<VideoFile[]> {
    const files = (await Promise.all(paths.map(findVideos))).flat();
    const videos: VideoFile[] = [];
    for (const file of files) {
      const { size } = await stat(file);
      if (size === 0) continue;
      const print = await fingerprint(file);
      this.previews.set(print, file);
      videos.push({
        file,
        name: basename(file),
        size,
        fingerprint: print,
        duplicates: this.store.findDuplicates(print),
      });
    }
    return videos;
  }

  /** Trả video cho thẻ <video>, hỗ trợ Range để tua được. */
  async serve(request: Request): Promise<Response> {
    const path = this.previews.get(new URL(request.url).pathname.slice(1));
    const info = path ? await stat(path).catch(() => null) : null;
    if (!path || !info) return new Response(null, { status: 404 });
    const range = request.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
    if (start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
    }
    const stream = Readable.toWeb(createReadStream(path, { start, end }));
    return new Response(stream as unknown as ReadableStream, {
      status: range ? 206 : 200,
      headers: {
        "Content-Type": VIDEO_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": String(end - start + 1),
        "Accept-Ranges": "bytes",
        ...(range && { "Content-Range": `bytes ${start}-${end}/${info.size}` }),
      },
    });
  }
}

async function findVideos(path: string): Promise<string[]> {
  const info = await stat(path).catch(() => null);
  if (!info) return [];
  if (!info.isDirectory()) return isVideo(path) ? [path] : [];
  const entries = await readdir(path, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && isVideo(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
}

function isVideo(name: string): boolean {
  // macOS tạo file phụ "._tên" trên ổ ngoài, không phải video.
  return !basename(name).startsWith("._") && extname(name).toLowerCase() in VIDEO_TYPES;
}
