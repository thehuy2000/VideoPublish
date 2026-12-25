import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { getTikTokStatus, planChunks, uploadTikTokDraft } from "../src/platforms/tiktok.ts";
import type { Post } from "../src/core/types.ts";
import { TikTokPublisher } from "../src/platforms/tiktokPublisher.ts";
import { serve, tempFile } from "./helpers.ts";

const MB = 1_000_000;

test("chia phần đúng quy định của TikTok ở mọi kích thước", () => {
  for (const size of [1, 4 * MB, 64 * MB, 64 * MB + 1, 95 * MB, 96 * MB, 1234567890, 4000 * MB]) {
    const { chunkSize, chunkCount } = planChunks(size);
    assert.equal(chunkCount, Math.floor(size / chunkSize));
    assert.ok(chunkCount >= 1 && chunkCount <= 1000);
    assert.ok(chunkSize <= 64 * MB);
    assert.ok(chunkSize >= 5 * MB || chunkSize === size);
    assert.ok(size - (chunkCount - 1) * chunkSize <= 128 * MB);
  }
});

test("gửi từng phần theo thứ tự, thử lại khi máy chủ lỗi", async (t) => {
  const content = randomBytes(70 * MB);
  const file = await tempFile("v.MP4", content);
  let received = Buffer.alloc(0);
  let failed = false;
  let base = "";
  base = await serve(t, (request, body, response) => {
    if (request.method === "POST") {
      assert.equal(request.url, "/post/publish/inbox/video/init/");
      assert.deepEqual(JSON.parse(body.toString()).source_info, {
        source: "FILE_UPLOAD",
        video_size: 70 * MB,
        chunk_size: 32 * MB,
        total_chunk_count: 2,
      });
      const data = { publish_id: "p1", upload_url: `${base}/upload?token=x` };
      response.end(JSON.stringify({ data, error: { code: "ok" } }));
      return;
    }
    assert.equal(request.url, "/upload?token=x");
    assert.equal(request.headers["content-type"], "video/mp4");
    if (received.length > 0 && !failed) {
      failed = true;
      return void response.writeHead(502).end();
    }
    const last = received.length + body.length - 1;
    assert.equal(request.headers["content-range"], `bytes ${received.length}-${last}/${70 * MB}`);
    received = Buffer.concat([received, body]);
    response.writeHead(received.length === content.length ? 201 : 206).end();
  });
  const id = await uploadTikTokDraft("token", file, { apiUrl: base, retryDelayMs: 1 });
  assert.equal(id, "p1");
  assert.ok(failed);
  assert.ok(received.equals(content));
});

test("giữ nguyên mã bài đăng 64 bit", async (t) => {
  const url = await serve(t, (_request, _body, response) => {
    response.end(
      '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7512345678901234567]},"error":{"code":"ok"}}',
    );
  });
  const status = await getTikTokStatus("token", "p1", { apiUrl: url });
  assert.deepEqual(status.publicPostIds, ["7512345678901234567"]);
});

test("báo mã lỗi khi quá số bản nháp chờ", async (t) => {
  const file = await tempFile("v.mp4", Buffer.alloc(10));
  const url = await serve(t, (_request, _body, response) => {
    const error = { code: "spam_risk_too_many_pending_share", message: "too many" };
    response.writeHead(403).end(JSON.stringify({ error }));
  });
  await assert.rejects(uploadTikTokDraft("token", file, { apiUrl: url }), {
    code: "spam_risk_too_many_pending_share",
  });
});

test("mở lại sau khi bị ngắt: TikTok đã nhận đủ thì không gửi bản nháp thứ hai", async (t) => {
  const url = await serve(t, (request, _body, response) => {
    assert.match(request.url!, /status\/fetch/);
    response.end('{"data":{"status":"SEND_TO_USER_INBOX"},"error":{"code":"ok"}}');
  });
  const publisher = new TikTokPublisher(async () => true, async () => "token", url);
  const outcome = await publisher.publish({ resume: "p1", file: "/none.mp4" } as Post, {
    signal: new AbortController().signal,
    onProgress: () => {},
    saveResume: () => {},
  });
  assert.deepEqual(outcome, { status: "waiting_user", remoteId: "p1" });
});
