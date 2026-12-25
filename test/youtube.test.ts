import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { validateYouTubeVideo, type YouTubeVideo } from "../src/core/validation.ts";
import { uploadToYouTube } from "../src/platforms/youtube.ts";
import { serve, tempFile } from "./helpers.ts";

const KB = 1024;
const video: YouTubeVideo = {
  file: "",
  title: "Thử",
  description: "Mô tả",
  privacy: "public",
  madeForKids: false,
  syntheticMedia: false,
};

test("hẹn giờ, gặp lỗi giữa chừng thì tải tiếp, không gửi trùng", async (t) => {
  const content = randomBytes(1000 * KB);
  const file = await tempFile("v.mp4", content);
  const publishAt = new Date(Date.now() + 3_600_000);
  let received = Buffer.alloc(0);
  let sessions = 0;
  let puts = 0;
  let base = "";
  base = await serve(t, (request, body, response) => {
    if (request.method === "POST") {
      sessions++;
      const { snippet, status } = JSON.parse(body.toString());
      assert.equal(snippet.title, "Thử");
      assert.equal(status.privacyStatus, "private");
      assert.equal(status.publishAt, publishAt.toISOString());
      assert.equal(request.headers["x-upload-content-length"], String(content.length));
      response.writeHead(200, { Location: `${base}/session` }).end();
      return;
    }
    const range = request.headers["content-range"]!;
    const incomplete = () => {
      const headers = received.length ? { Range: `bytes=0-${received.length - 1}` } : {};
      response.writeHead(308, headers).end();
    };
    if (range.startsWith("bytes */")) return incomplete();
    puts++;
    assert.equal(Number(range.match(/bytes (\d+)-/)![1]), received.length);
    if (puts === 2) {
      // Chỉ nhận một nửa phần này rồi ngắt kết nối.
      received = Buffer.concat([received, body.subarray(0, 128 * KB)]);
      request.socket.destroy();
      return;
    }
    if (puts === 3) return void response.writeHead(503).end();
    received = Buffer.concat([received, body]);
    if (received.length < content.length) return incomplete();
    response.writeHead(201).end(JSON.stringify({ id: "abc", status: { privacyStatus: "private" } }));
  });

  const result = await uploadToYouTube("token", { ...video, file, publishAt }, {
    uploadUrl: base,
    chunkSize: 256 * KB,
    retryDelayMs: 1,
  });
  assert.equal(result.id, "abc");
  assert.equal(sessions, 1);
  assert.ok(received.equals(content));
});

test("mất phản hồi cuối cùng vẫn lấy được mã video, không tải lại", async (t) => {
  const file = await tempFile("v.mp4", Buffer.alloc(10));
  let base = "";
  let puts = 0;
  base = await serve(t, (request, _body, response) => {
    if (request.method === "POST") return void response.writeHead(200, { Location: base }).end();
    if (request.headers["content-range"]!.startsWith("bytes */")) {
      return void response.end(JSON.stringify({ id: "done" }));
    }
    puts++;
    request.socket.destroy();
  });
  const result = await uploadToYouTube("token", { ...video, file }, { uploadUrl: base, retryDelayMs: 1 });
  assert.equal(result.id, "done");
  assert.equal(puts, 1);
});

test("hết hạn mức thì dừng ngay và giữ mã lỗi", async (t) => {
  const file = await tempFile("v.mp4", Buffer.alloc(10));
  const url = await serve(t, (_request, _body, response) => {
    response
      .writeHead(403)
      .end(JSON.stringify({ error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } }));
  });
  await assert.rejects(uploadToYouTube("token", { ...video, file }, { uploadUrl: url }), {
    code: "quotaExceeded",
  });
});

test("chặn giờ hẹn đã qua, chữ quá dài và ký tự cấm", () => {
  assert.deepEqual(validateYouTubeVideo(video), []);
  assert.equal(validateYouTubeVideo({ ...video, publishAt: new Date(0) }).length, 1);
  assert.equal(validateYouTubeVideo({ ...video, title: "a".repeat(101) }).length, 1);
  assert.equal(validateYouTubeVideo({ ...video, description: "<b>" }).length, 1);
});

test("tải tiếp phiên cũ; phiên hết hạn thì tạo phiên mới", async (t) => {
  const file = await tempFile("v.mp4", Buffer.from("0123456789"));
  const puts: string[] = [];
  let base = "";
  base = await serve(t, (request, body, response) => {
    if (request.method === "POST") return void response.writeHead(200, { Location: `${base}/new` }).end();
    if (request.url === "/expired") return void response.writeHead(404).end();
    if (request.headers["content-range"]!.startsWith("bytes */")) {
      return void response.writeHead(308, { Range: "bytes=0-3" }).end();
    }
    puts.push(`${request.url} ${body}`);
    response.end(JSON.stringify({ id: "x" }));
  });
  const options = { uploadUrl: base, retryDelayMs: 1 };
  await uploadToYouTube("token", { ...video, file }, { ...options, sessionUrl: `${base}/old` });
  await uploadToYouTube("token", { ...video, file }, { ...options, sessionUrl: `${base}/expired` });
  assert.deepEqual(puts, ["/old 456789", "/new 0123456789"]);
});
