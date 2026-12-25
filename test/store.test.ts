import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fingerprint } from "../src/core/fingerprint.ts";
import { spreadSlots } from "../src/core/slots.ts";
import { Store } from "../src/core/store.ts";
import type { NewPost } from "../src/core/types.ts";
import { tempFile } from "./helpers.ts";

const post: NewPost = {
  platform: "youtube",
  file: "/v.mp4",
  fingerprint: "f1",
  title: "Tiêu đề 'có nháy'",
  description: "Mô tả\nhai dòng",
  privacy: "public",
  madeForKids: false,
  syntheticMedia: true,
  format: "video",
  publishAt: 123,
  simulated: false,
};

test("nâng cấp dữ liệu của phiên bản trước khi có Reels", async () => {
  const path = join(dirname(await tempFile("x", Buffer.alloc(0))), "data.db");
  const old = new Store(path);
  old.addPosts([post], 5);
  old.close();
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE posts DROP COLUMN format; PRAGMA user_version = 1");
  db.close();

  const upgraded = new Store(path);
  assert.equal(upgraded.getPost(1)?.title, post.title);
  assert.equal(upgraded.getPost(1)?.format, "video");
  upgraded.addPosts([{ ...post, platform: "facebook", format: "reel" }], 6);
  assert.equal(upgraded.getPost(2)?.format, "reel");
  upgraded.close();
});

test("dữ liệu còn nguyên sau khi mở lại", async () => {
  const dir = dirname(await tempFile("x", Buffer.alloc(0)));
  const path = join(dir, "data.db");
  const first = new Store(path);
  first.addPosts([post, { ...post, platform: "tiktok", simulated: true }], 5);
  first.setSetting("key", "value");
  first.close();
  const second = new Store(path);
  const saved = second.listPosts();
  assert.equal(saved.length, 2);
  assert.deepEqual({ ...saved[0], ...post }, saved[0]);
  assert.equal(second.getSetting("key"), "value");
  // Bài mô phỏng không được tính là đã đăng.
  assert.deepEqual(second.findDuplicates("f1").map((row) => row.platform), ["youtube"]);
  second.close();
  await rm(dir, { recursive: true });
});

test("nhận ra file trùng nội dung dù khác tên", async () => {
  const content = Buffer.alloc(3_000_000, 1);
  const [a, b] = [await tempFile("a.mp4", content), await tempFile("b.mp4", content)];
  assert.equal(await fingerprint(a), await fingerprint(b));
  content[2_999_999] = 2;
  assert.notEqual(await fingerprint(a), await fingerprint(await tempFile("c.mp4", content)));
});

test("rải lịch theo các giờ mỗi ngày và bỏ qua giờ đã qua", () => {
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const slots = spreadSlots(4, "2026-12-30", ["19:00", "11:00"], now);
  assert.deepEqual(
    slots,
    [
      new Date(2026, 11, 30, 19),
      new Date(2026, 11, 31, 11),
      new Date(2026, 11, 31, 19),
      new Date(2027, 0, 1, 11),
    ].map(Number),
  );
  assert.deepEqual(spreadSlots(1, "2020-01-01", ["19:00"], now), [slots[0]]);
  assert.deepEqual(spreadSlots(3, "2026-12-30", [], now), []);
});
