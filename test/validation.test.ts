import assert from "node:assert/strict";
import { test } from "node:test";
import { isYouTubeShort, validateDraft, type Draft } from "../src/core/validation.ts";

const DAY = 24 * 60 * 60_000;
const reel = {
  youtube: false,
  tiktok: false,
  facebook: true,
  facebookFormat: "reel",
  publishAt: null,
  duration: 30,
  width: 1080,
  height: 1920,
} as Draft;

test("YouTube xếp video dọc hoặc vuông đến 3 phút vào Shorts", () => {
  assert.equal(isYouTubeShort({ duration: 180, width: 1080, height: 1920 }), true);
  assert.equal(isYouTubeShort({ duration: 60, width: 1080, height: 1080 }), true);
  assert.equal(isYouTubeShort({ duration: 181, width: 1080, height: 1920 }), false);
  assert.equal(isYouTubeShort({ duration: 30, width: 1920, height: 1080 }), false);
  assert.equal(isYouTubeShort({ duration: null, width: 1080, height: 1920 }), null);
});

test("Reels chỉ nhận video dọc, 3 đến 90 giây, hẹn trong 29 ngày", () => {
  const now = Date.now();
  assert.deepEqual(validateDraft(reel, now), []);
  assert.deepEqual(validateDraft({ ...reel, duration: null, width: null, height: null }, now), []);
  const rejected: Partial<Draft>[] = [
    { duration: 2 },
    { duration: 91 },
    { width: 1920, height: 1080 },
    { width: 480, height: 854 },
    { publishAt: now + 30 * DAY },
  ];
  for (const changes of rejected) {
    assert.equal(validateDraft({ ...reel, ...changes }, now).length, 1, JSON.stringify(changes));
    assert.deepEqual(validateDraft({ ...reel, ...changes, facebookFormat: "video" }, now), []);
  }
});
