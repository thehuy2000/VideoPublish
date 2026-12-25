import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { test } from "node:test";
import { getAccessToken, type OAuthProvider } from "../src/core/oauth.ts";
import { fileTokenStore } from "../src/core/tokens.ts";
import { tiktokProvider } from "../src/platforms/tiktok.ts";
import { youtubeProvider } from "../src/platforms/youtube.ts";
import { serve, tempFile } from "./helpers.ts";

const newStore = async () => fileTokenStore("t", dirname(await tempFile("x", Buffer.alloc(0))));

for (const [name, base] of [
  ["Google", youtubeProvider("id", "secret")],
  ["TikTok", tiktokProvider("id", "secret")],
] as const) {
  test(`${name}: đăng nhập với PKCE rồi dùng lại token đã lưu`, async (t) => {
    let authorize = new URLSearchParams();
    let requests = 0;
    const url = await serve(t, (_request, body, response) => {
      requests++;
      const form = new URLSearchParams(body.toString());
      assert.equal(form.get(base.clientIdParam), "id");
      assert.equal(form.get("redirect_uri"), authorize.get("redirect_uri"));
      const encoding = name === "TikTok" ? "hex" : "base64url";
      const expected = createHash("sha256").update(form.get("code_verifier")!).digest(encoding);
      assert.equal(authorize.get("code_challenge"), expected);
      response.end(
        JSON.stringify({
          access_token: "a1",
          refresh_token: "r1",
          expires_in: 3600,
          scope: base.scopes.join(base.scopeSeparator),
        }),
      );
    });
    const provider: OAuthProvider = { ...base, tokenUrl: url, redirectPort: 0 };
    const store = await newStore();
    const open = (address: string) => {
      authorize = new URL(address).searchParams;
      const callback = authorize.get("redirect_uri")!;
      void (async () => {
        // Yêu cầu sai state phải bị bỏ qua.
        assert.equal((await fetch(`${callback}?code=bad&state=wrong`)).status, 404);
        await fetch(`${callback}?code=good&state=${authorize.get("state")}`);
      })();
    };
    assert.equal(await getAccessToken(provider, store, open), "a1");
    assert.equal(authorize.get("scope"), base.scopes.join(base.scopeSeparator));
    assert.equal(await getAccessToken(provider, store, open), "a1");
    assert.equal(requests, 1);
  });
}

test("làm mới token hết hạn và giữ refresh token cũ nếu không có cái mới", async (t) => {
  const url = await serve(t, (_request, body, response) => {
    assert.equal(new URLSearchParams(body.toString()).get("refresh_token"), "r1");
    response.end(JSON.stringify({ access_token: "a2", expires_in: 3600 }));
  });
  const store = await newStore();
  await store.save({ accessToken: "a1", refreshToken: "r1", expiresAt: 0 });
  const provider = { ...youtubeProvider("id", "secret"), tokenUrl: url };
  const open = () => assert.fail("không được mở trình duyệt");
  assert.equal(await getAccessToken(provider, store, open), "a2");
  assert.equal((await store.load())?.refreshToken, "r1");
});

test("thiếu quyền thì báo lỗi rõ ràng", async (t) => {
  const url = await serve(t, (_request, _body, response) => {
    response.end(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 1, scope: "user.info.basic" }));
  });
  const provider = { ...tiktokProvider("id", "secret"), tokenUrl: url, redirectPort: 0 };
  const open = (address: string) => {
    const params = new URL(address).searchParams;
    void fetch(`${params.get("redirect_uri")}?code=c&state=${params.get("state")}`);
  };
  await assert.rejects(getAccessToken(provider, await newStore(), open), /video\.upload/);
});

test("file token chỉ chủ máy đọc được", { skip: process.platform === "win32" }, async () => {
  const dir = dirname(await tempFile("x", Buffer.alloc(0)));
  await fileTokenStore("t", dir).save({ accessToken: "a", refreshToken: "r", expiresAt: 0 });
  assert.equal((await stat(`${dir}/t.json`)).mode & 0o777, 0o600);
});
