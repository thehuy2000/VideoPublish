import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test, type TestContext } from "node:test";
import { LoginRequiredError } from "../src/core/oauth.ts";
import type { Post } from "../src/core/types.ts";
import { FACEBOOK_REDIRECT_URI, getFacebookPages, readLoginRedirect } from "../src/platforms/facebook.ts";
import { FacebookPublisher } from "../src/platforms/facebookPublisher.ts";
import { serve, tempFile } from "./helpers.ts";

const MINUTE = 60_000;
const page = { id: "11", name: "Trang", token: "page-token" };
const error = (body: object) => JSON.stringify({ error: body });

/** Máy chủ giả lập giao thức tải theo phần của Facebook, mỗi phần tối đa 400 byte. */
async function setup(t: TestContext, changes: Partial<Post> = {}) {
  const content = randomBytes(1000);
  const file = await tempFile("v.mp4", content);
  const facebook = {
    received: Buffer.alloc(0),
    sessions: 0,
    finished: [] as Record<string, string>[],
    video: null as object | null,
    /** Trả về true để thay thế phản hồi bình thường. */
    intercept: (_phase: string, _response: import("node:http").ServerResponse): boolean => false,
  };
  const offsets = () => ({
    start_offset: String(facebook.received.length),
    end_offset: String(Math.min(facebook.received.length + 400, content.length)),
  });
  const url = await serve(t, async (request, body, response) => {
    assert.equal(request.headers.authorization, "Bearer page-token");
    if (request.method === "GET") {
      const missing = error({ code: 100, error_subcode: 33, message: "missing" });
      response.writeHead(facebook.video ? 200 : 400).end(facebook.video ? JSON.stringify(facebook.video) : missing);
      return;
    }
    assert.equal(request.url, "/11/videos");
    const form = await new Response(new Uint8Array(body), {
      headers: { "content-type": request.headers["content-type"]! },
    }).formData();
    const phase = form.get("upload_phase") as string;
    if (facebook.intercept(phase, response)) return;
    if (phase === "start") {
      facebook.sessions++;
      facebook.received = Buffer.alloc(0);
      assert.equal(form.get("file_size"), "1000");
      response.end(JSON.stringify({ upload_session_id: "s", video_id: "v", ...offsets() }));
    } else if (phase === "transfer") {
      if (Number(form.get("start_offset")) !== facebook.received.length) {
        response.writeHead(400).end(error({ code: 6001, message: "offset", error_data: offsets() }));
        return;
      }
      const chunk = Buffer.from(await (form.get("video_file_chunk") as File).arrayBuffer());
      facebook.received = Buffer.concat([facebook.received, chunk]);
      response.end(JSON.stringify(offsets()));
    } else {
      facebook.finished.push(Object.fromEntries([...form].map(([key, value]) => [key, String(value)])));
      response.end(JSON.stringify({ success: true }));
    }
  });
  const clock = { now: Date.now() };
  let expired = false;
  const publisher = new FacebookPublisher(
    {
      isReady: () => true,
      currentPage: () => page,
      findPage: (id) => (id === page.id ? page : undefined),
      expire: () => void (expired = true),
    },
    { graphUrl: url, videoUrl: url, retryDelayMs: 1 },
    () => clock.now,
  );
  const saved: (string | null)[] = [];
  const post = { file, description: "Chào\n#tag", publishAt: null, resume: null, createdAt: clock.now, ...changes } as Post;
  const publish = (resume: string | null = post.resume) =>
    publisher.publish(
      { ...post, resume },
      {
        signal: new AbortController().signal,
        onProgress: () => {},
        saveResume: (value) => void saved.push(value),
      },
    );
  return { content, facebook, publisher, publish, post, saved, clock, isExpired: () => expired };
}

test("tải từng phần rồi hẹn giờ trên Facebook", async (t) => {
  const publishAt = Date.now() + 60 * MINUTE;
  const { content, facebook, publish } = await setup(t, { publishAt });
  assert.deepEqual(await publish(), { status: "scheduled", remoteId: "11/v" });
  assert.ok(facebook.received.equals(content));
  assert.equal(facebook.finished[0]?.published, "false");
  assert.equal(facebook.finished[0]?.scheduled_publish_time, String(Math.floor(publishAt / 1000)));
  // FormData đổi xuống dòng thành CRLF theo chuẩn HTML.
  assert.equal(facebook.finished[0]?.description?.replace("\r\n", "\n"), "Chào\n#tag");
});

test("đăng ngay thì theo dõi đến khi Facebook xử lý xong", async (t) => {
  const { facebook, publisher, publish, post } = await setup(t);
  const outcome = await publish();
  assert.deepEqual(outcome, { status: "processing", remoteId: "11/v" });
  assert.equal(facebook.finished[0]?.published, "true");
  const uploaded = { ...post, ...outcome } as Post;
  facebook.video = { published: true, status: { video_status: "processing" } };
  assert.equal(await publisher.check(uploaded, Date.now()), null);
  facebook.video = { published: true, status: { video_status: "ready" } };
  assert.equal((await publisher.check(uploaded, Date.now()))?.status, "done");
  facebook.video = null;
  assert.equal((await publisher.check(uploaded, Date.now()))?.status, "failed");
});

test("mất phản hồi giữa chừng thì đi tiếp đúng chỗ", async (t) => {
  const { content, facebook, publish } = await setup(t);
  let dropped = false;
  facebook.intercept = (phase, response) => {
    if (phase !== "transfer" || dropped) return false;
    dropped = true;
    facebook.received = content.subarray(0, 400); // Đã nhận, nhưng phản hồi bị mất.
    response.destroy();
    return true;
  };
  await publish();
  assert.ok(facebook.received.equals(content));
  assert.equal(facebook.sessions, 1);
});

test("mở lại ứng dụng: không đăng lần hai nếu lệnh đăng đã tới nơi", async (t) => {
  const { facebook, publish, saved } = await setup(t);
  facebook.intercept = (phase, response) => phase === "finish" && Boolean(response.destroy());
  await assert.rejects(publish(), TypeError);
  facebook.intercept = () => false;
  facebook.video = { published: true };
  assert.equal((await publish(saved.at(-1)!)).status, "processing");
  assert.equal(facebook.finished.length, 0);
  // Chưa tới nơi thì gửi lại lệnh đăng, không tải lại video.
  facebook.video = { published: false };
  await publish(saved.at(-1)!);
  assert.equal(facebook.finished.length, 1);
  assert.equal(facebook.sessions, 1);
});

test("phiên cũ hết hạn thì tải lại từ đầu", async (t) => {
  const { content, facebook, publish } = await setup(t);
  facebook.intercept = (phase, response) => {
    if (phase !== "transfer" || facebook.sessions > 0) return false;
    response.writeHead(400).end(error({ code: 6000, message: "expired" }));
    return true;
  };
  await publish(JSON.stringify({ sessionId: "old", videoId: "o", start: 400, end: 800, pageId: "11" }));
  assert.equal(facebook.sessions, 1);
  assert.ok(facebook.received.equals(content));
});

test("sát giờ hẹn thì đợi rồi đăng ngay; quá trễ thì báo lỡ giờ", async (t) => {
  const soon = await setup(t, { publishAt: Date.now() + 30 });
  setTimeout(() => (soon.clock.now += 1000), 20);
  assert.equal((await soon.publish()).status, "processing");
  assert.equal(soon.facebook.finished[0]?.published, "true");

  const late = await setup(t, { publishAt: Date.now() - 11 * MINUTE });
  assert.equal((await late.publish()).status, "missed");
  assert.equal(late.facebook.finished.length, 0);
});

test("token bị thu hồi thì yêu cầu đăng nhập lại", async (t) => {
  const { facebook, publish, isExpired } = await setup(t);
  facebook.intercept = (_phase, response) => {
    response.writeHead(400).end(error({ code: 190, message: "expired" }));
    return true;
  };
  await assert.rejects(publish(), LoginRequiredError);
  assert.ok(isExpired());
});

test("đọc kết quả đăng nhập và kiểm tra state", () => {
  assert.equal(readLoginRedirect("https://www.facebook.com/login", "s"), null);
  assert.equal(readLoginRedirect(`${FACEBOOK_REDIRECT_URI}#access_token=t&state=s`, "s"), "t");
  assert.throws(() => readLoginRedirect(`${FACEBOOK_REDIRECT_URI}#access_token=t&state=x`, "s"));
  assert.throws(() => readLoginRedirect(`${FACEBOOK_REDIRECT_URI}?error=access_denied`, "s"));
  assert.equal(readLoginRedirect("https://evil.example/connect/login_success.html#access_token=t&state=s", "s"), null);
});

test("chỉ lấy những Trang được quyền đăng", async (t) => {
  const url = await serve(t, (request, _body, response) => {
    const { pathname, searchParams } = new URL(request.url!, "http://x");
    if (pathname === "/oauth/access_token") {
      assert.equal(searchParams.get("fb_exchange_token"), "short");
      return void response.end(JSON.stringify({ access_token: "long" }));
    }
    assert.equal(request.headers.authorization, "Bearer long");
    const data =
      pathname === "/me/permissions"
        ? ["pages_show_list", "pages_read_engagement", "pages_manage_posts"].map((permission) => ({
            permission,
            status: "granted",
          }))
        : [
            { id: "1", name: "A", access_token: "a", tasks: ["CREATE_CONTENT"] },
            { id: "2", name: "B", access_token: "b", tasks: ["ANALYZE"] },
          ];
    response.end(JSON.stringify({ data }));
  });
  assert.deepEqual(await getFacebookPages("id", "secret", "short", url), [{ id: "1", name: "A", token: "a" }]);
});
