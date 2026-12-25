import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import type { Post } from "../src/core/types.ts";
import { FacebookPublisher } from "../src/platforms/facebookPublisher.ts";
import { serve, tempFile } from "./helpers.ts";

const page = { id: "11", name: "Trang", token: "page-token" };
const content = randomBytes(200_000);

/** Máy chủ giả lập giao thức đăng Reels của Facebook. */
async function setup(t: TestContext, changes: Partial<Post> = {}) {
  const file = await tempFile("v.mp4", content);
  const facebook = {
    received: Buffer.alloc(0),
    offsets: [] as number[],
    sessions: 0,
    finished: [] as Record<string, string>[],
    status: {} as object,
    /** Trả về true để thay thế phản hồi bình thường. */
    intercept: (_step: string, _response: ServerResponse): boolean => false,
  };
  const url = await serve(t, async (request, body, response) => {
    if (request.url?.startsWith("/upload/")) {
      if (facebook.intercept("upload", response)) return;
      assert.equal(request.headers.authorization, "OAuth page-token");
      assert.equal(request.headers.file_size, String(content.length));
      const offset = Number(request.headers.offset);
      assert.equal(request.headers["content-length"], String(content.length - offset));
      facebook.offsets.push(offset);
      facebook.received = Buffer.concat([facebook.received.subarray(0, offset), body]);
      response.end(JSON.stringify({ success: true }));
      return;
    }
    assert.equal(request.headers.authorization, "Bearer page-token");
    if (request.method === "GET") {
      const uploading_phase = { bytes_transfered: facebook.received.length };
      response.end(JSON.stringify({ status: { uploading_phase, ...facebook.status } }));
      return;
    }
    assert.equal(request.url, "/11/video_reels");
    const form = await new Response(new Uint8Array(body), {
      headers: { "content-type": request.headers["content-type"]! },
    }).formData();
    const step = form.get("upload_phase") as string;
    if (facebook.intercept(step, response)) return;
    if (step === "start") {
      facebook.sessions++;
      facebook.received = Buffer.alloc(0);
      response.end(JSON.stringify({ video_id: "v", upload_url: `${url}/upload/v` }));
    } else {
      facebook.finished.push(Object.fromEntries([...form].map(([key, value]) => [key, String(value)])));
      response.end(JSON.stringify({ success: true }));
    }
  });
  const publisher = new FacebookPublisher(
    {
      isReady: () => true,
      currentPage: () => page,
      findPage: (id) => (id === page.id ? page : undefined),
      expire: () => {},
    },
    { graphUrl: url, videoUrl: url, retryDelayMs: 1 },
  );
  const saved: (string | null)[] = [];
  const progress: number[] = [];
  const post = {
    file,
    format: "reel",
    description: "Chào",
    publishAt: null,
    resume: null,
    createdAt: Date.now(),
    ...changes,
  } as Post;
  const publish = (resume: string | null = null) =>
    publisher.publish(
      { ...post, resume },
      {
        signal: new AbortController().signal,
        onProgress: (sent) => void progress.push(sent),
        saveResume: (value) => void saved.push(value),
      },
    );
  return { facebook, publisher, publish, post, saved, progress };
}

test("đăng Reels ngay", async (t) => {
  const { facebook, publish, progress } = await setup(t);
  assert.deepEqual(await publish(), { status: "processing", remoteId: "11/v" });
  assert.ok(facebook.received.equals(content));
  assert.equal(facebook.finished[0]?.video_state, "PUBLISHED");
  assert.equal(facebook.finished[0]?.video_id, "v");
  assert.equal(facebook.finished[0]?.description, "Chào");
  assert.equal(progress.at(-1), content.length);
});

test("hẹn giờ Reels", async (t) => {
  const publishAt = Date.now() + 60 * 60_000;
  const { facebook, publish } = await setup(t, { publishAt });
  assert.equal((await publish()).status, "scheduled");
  assert.equal(facebook.finished[0]?.video_state, "SCHEDULED");
  assert.equal(facebook.finished[0]?.scheduled_publish_time, String(Math.floor(publishAt / 1000)));
});

test("đứt giữa chừng thì gửi tiếp từ chỗ Facebook đã nhận", async (t) => {
  const { facebook, publish } = await setup(t);
  let dropped = false;
  facebook.intercept = (step, response) => {
    if (step !== "upload" || dropped) return false;
    dropped = true;
    facebook.received = content.subarray(0, 70_000);
    response.destroy();
    return true;
  };
  await publish();
  assert.deepEqual(facebook.offsets, [70_000]);
  assert.equal(facebook.sessions, 1);
  assert.ok(facebook.received.equals(content));
});

test("mở lại ứng dụng: không tải lại và không đăng Reels hai lần", async (t) => {
  const { facebook, publish, saved } = await setup(t);
  facebook.intercept = (step, response) => step === "finish" && Boolean(response.destroy());
  await assert.rejects(publish(), TypeError);
  facebook.intercept = () => false;
  // Lệnh đăng chưa tới nơi: gửi lại, không tải lại video.
  assert.equal((await publish(saved.at(-1)!)).status, "processing");
  assert.equal(facebook.finished.length, 1);
  // Lệnh đăng đã tới nơi: không gửi lại.
  facebook.status = { publishing_phase: { publish_status: "published" } };
  assert.equal((await publish(saved.at(-1)!)).status, "processing");
  assert.equal(facebook.finished.length, 1);
  assert.equal(facebook.offsets.length, 1);
  assert.equal(facebook.sessions, 1);
});

test("báo lý do khi Facebook từ chối file hoặc không xử lý được", async (t) => {
  const { facebook, publisher, publish, post } = await setup(t);
  facebook.intercept = (step, response) => {
    if (step !== "upload") return false;
    const debug_info = { retriable: false, type: "ProcessingFailedError", message: "Request processing failed" };
    response.writeHead(400).end(JSON.stringify({ debug_info }));
    return true;
  };
  await assert.rejects(publish(), /Request processing failed/);

  facebook.status = {
    video_status: "processing",
    processing_phase: { status: "error", error: { message: "Resolution too low" } },
  };
  const outcome = await publisher.check({ ...post, status: "processing", remoteId: "11/v" }, Date.now());
  assert.equal(outcome?.status, "failed");
  assert.match(String(outcome && "error" in outcome && outcome.error), /Resolution too low/);
});
