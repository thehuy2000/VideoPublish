import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ApiError } from "../src/core/errors.ts";
import { Scheduler } from "../src/core/scheduler.ts";
import { Store } from "../src/core/store.ts";
import type { NewPost, Platform, Post } from "../src/core/types.ts";
import type { Outcome, PublishContext, Publisher } from "../src/platforms/publisher.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = new Date(2026, 0, 1, 12).getTime();

class FakePublisher implements Publisher {
  ready = true;
  published: number[] = [];
  onPublish: (post: Post, context: PublishContext) => Promise<Outcome> = async () => ({ status: "done" });
  onCheck: (post: Post) => Outcome | null = () => null;
  async isReady() {
    return this.ready;
  }
  publish(post: Post, context: PublishContext) {
    this.published.push(post.id);
    return this.onPublish(post, context);
  }
  async check(post: Post) {
    return this.onCheck(post);
  }
}

function setup(t: TestContext) {
  const clock = { now: START };
  const store = new Store(":memory:");
  const publishers = { youtube: new FakePublisher(), tiktok: new FakePublisher(), facebook: new FakePublisher() };
  const statuses: string[] = [];
  const create = () =>
    new Scheduler({
      store,
      publisherFor: (platform) => publishers[platform],
      now: () => clock.now,
      onStatus: (post) => statuses.push(post.status),
    });
  const scheduler = create();
  t.after(() => store.close());
  const add = (platform: Platform, changes: Partial<NewPost> = {}): number => {
    store.addPosts(
      [
        {
          platform,
          file: "/v.mp4",
          fingerprint: "f",
          title: "t",
          description: "",
          privacy: "private",
          madeForKids: false,
          syntheticMedia: false,
          format: "video",
          publishAt: null,
          simulated: false,
          ...changes,
        },
      ],
      clock.now,
    );
    return Math.max(...store.listPosts().map((post) => post.id));
  };
  /** Cho thời gian trôi như khi ứng dụng đang chạy: mỗi phút một nhịp. */
  const live = async (duration: number, target = scheduler) => {
    for (const end = clock.now + duration; clock.now < end; ) {
      clock.now = Math.min(end, clock.now + MINUTE);
      await target.tick();
      await target.idle();
    }
  };
  const run = async (target = scheduler) => {
    await target.tick();
    await target.idle();
  };
  return { clock, store, publishers, scheduler, statuses, create, add, live, run };
}

test("YouTube hẹn giờ được tải lên ngay, TikTok chờ đến đúng giờ", async (t) => {
  const { store, publishers, add, live, run } = setup(t);
  publishers.youtube.onPublish = async () => ({ status: "scheduled", remoteId: "y" });
  const youtube = add("youtube", { publishAt: START + 30 * MINUTE });
  const tiktok = add("tiktok", { publishAt: START + 30 * MINUTE });
  await run();
  assert.equal(store.getPost(youtube)?.status, "scheduled");
  assert.equal(store.getPost(tiktok)?.status, "queued");
  await live(29 * MINUTE);
  assert.deepEqual(publishers.tiktok.published, []);
  await live(MINUTE);
  assert.deepEqual(publishers.tiktok.published, [tiktok]);
});

test("mỗi nền tảng tải từng video một, và không đăng bài nào hai lần", async (t) => {
  const { publishers, add, run, scheduler } = setup(t);
  let active = 0;
  publishers.youtube.onPublish = async () => {
    assert.equal(++active, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return { status: "done" };
  };
  const ids = [add("youtube"), add("youtube"), add("youtube")];
  await Promise.all([scheduler.tick(), scheduler.tick(), run()]);
  assert.deepEqual(publishers.youtube.published, ids);
});

test("máy tắt lúc đến giờ thì hỏi lại, không tự đăng muộn", async (t) => {
  const { clock, store, publishers, create, add, run, scheduler } = setup(t);
  const tiktok = add("tiktok", { publishAt: START + 30 * MINUTE });
  const youtube = add("youtube", { publishAt: START + 30 * MINUTE });
  await scheduler.stop();
  clock.now += DAY;
  const reopened = create();
  await run(reopened);
  assert.equal(store.getPost(tiktok)?.status, "missed");
  assert.equal(store.getPost(youtube)?.status, "missed");
  assert.deepEqual(publishers.tiktok.published, []);

  reopened.publishNow(youtube);
  await reopened.idle();
  const post = store.getPost(youtube);
  assert.equal(post?.status, "done");
  assert.equal(post?.publishAt, null);
  assert.equal(post?.privacy, "public");
});

test("máy ngủ qua giờ hẹn cũng là lỡ giờ", async (t) => {
  const { clock, store, add, run } = setup(t);
  const id = add("tiktok", { publishAt: START + 30 * MINUTE });
  await run();
  clock.now += DAY;
  await run();
  assert.equal(store.getPost(id)?.status, "missed");
});

test("chưa kết nối tài khoản thì chờ, quá giờ thì báo lỡ", async (t) => {
  const { store, publishers, add, live, run } = setup(t);
  publishers.tiktok.ready = false;
  const now = add("tiktok");
  const later = add("tiktok", { publishAt: START + 5 * MINUTE });
  await live(20 * MINUTE);
  assert.equal(store.getPost(now)?.status, "queued");
  assert.equal(store.getPost(later)?.status, "missed");
  publishers.tiktok.ready = true;
  await run();
  assert.deepEqual(publishers.tiktok.published, [now]);
});

test("lỗi mạng thì tự thử lại, lỗi vĩnh viễn thì dừng", async (t) => {
  const { store, publishers, add, live, run, scheduler } = setup(t);
  let calls = 0;
  publishers.youtube.onPublish = async () => {
    if (++calls < 3) throw new TypeError("fetch failed");
    return { status: "done" };
  };
  const id = add("youtube");
  await run();
  assert.equal(store.getPost(id)?.status, "queued");
  assert.equal(store.getPost(id)?.error, "Mất kết nối mạng.");
  await live(5 * MINUTE);
  assert.equal(store.getPost(id)?.status, "done");
  assert.equal(store.getPost(id)?.error, null);

  publishers.youtube.onPublish = async () => {
    throw new ApiError("YouTube", 400, "invalidTitle", "bad");
  };
  const bad = add("youtube");
  await run();
  assert.equal(store.getPost(bad)?.status, "failed");
  publishers.youtube.onPublish = async () => ({ status: "done" });
  scheduler.retry(bad);
  await scheduler.idle();
  assert.equal(store.getPost(bad)?.status, "done");
});

test("hết hạn mức thì chờ một giờ rồi thử lại", async (t) => {
  const { store, publishers, add, live, run } = setup(t);
  publishers.tiktok.onPublish = async () => {
    throw new ApiError("TikTok", 403, "spam_risk_too_many_pending_share", "limit");
  };
  const id = add("tiktok");
  await run();
  assert.equal(store.getPost(id)?.status, "queued");
  await live(59 * MINUTE);
  assert.equal(publishers.tiktok.published.length, 1);
  await live(MINUTE);
  assert.equal(publishers.tiktok.published.length, 2);
});

test("tắt ứng dụng giữa chừng rồi mở lại thì tải tiếp bằng dữ liệu đã lưu", async (t) => {
  const { store, publishers, scheduler, create, add, run } = setup(t);
  publishers.youtube.onPublish = (_post, { signal, saveResume }) => {
    saveResume("session-1");
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  };
  const id = add("youtube");
  await scheduler.tick();
  assert.equal(store.getPost(id)?.status, "uploading");
  await scheduler.stop();

  let resumed: string | null = null;
  publishers.youtube.onPublish = async (post) => {
    resumed = post.resume;
    return { status: "done" };
  };
  await run(create());
  assert.equal(resumed, "session-1");
  assert.equal(store.getPost(id)?.status, "done");
});

test("xóa bài đang tải thì dừng tải", async (t) => {
  const { store, publishers, scheduler, statuses, add } = setup(t);
  publishers.youtube.onPublish = (_post, { signal }) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const id = add("youtube");
  await scheduler.tick();
  scheduler.remove(id);
  await scheduler.idle();
  assert.equal(store.getPost(id), null);
  assert.deepEqual(statuses, ["uploading"]);
});

test("theo dõi bản nháp TikTok đến khi người dùng đăng", async (t) => {
  const { store, publishers, statuses, add, live, run } = setup(t);
  publishers.tiktok.onPublish = async () => ({ status: "processing", remoteId: "p" });
  publishers.tiktok.onCheck = () => ({ status: "waiting_user" });
  const id = add("tiktok");
  await run();
  await live(MINUTE);
  assert.equal(store.getPost(id)?.status, "waiting_user");
  publishers.tiktok.onCheck = () => ({ status: "done", note: "ok" });
  await live(2 * MINUTE);
  assert.equal(store.getPost(id)?.status, "done");
  assert.deepEqual(statuses, ["uploading", "processing", "waiting_user", "done"]);
});

test("không sửa hay gửi lại được video đã có trên YouTube", async (t) => {
  const { store, publishers, scheduler, add, run } = setup(t);
  publishers.youtube.onPublish = async () => ({ status: "failed", remoteId: "y", error: "x" });
  const id = add("youtube");
  await run();
  assert.equal(store.getPost(id)?.status, "failed");
  assert.throws(() => scheduler.retry(id));
});
