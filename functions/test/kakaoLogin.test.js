const test = require("node:test");
const assert = require("node:assert");
const { createLoginHandler, ADMIN_ID } = require("../kakaoLogin");

function setup({ kakao, owners = {}, appInfo }) {
  const written = {};
  const db = { collection: () => ({ doc: (id) => ({
    get: async () => ({ exists: id in owners, data: () => owners[id] }),
    set: async (v) => { written[id] = v; owners[id] = v; },
  })}) };
  const auth = { createCustomToken: async (uid, claims) => `TOKEN(${uid},${JSON.stringify(claims)})` };
  const fetchFn = async (url) => {
    if (url.includes("v2/user/me")) return { ok: !!kakao, json: async () => kakao || { msg: "bad" } };
    if (url.includes("access_token_info")) return { ok: true, json: async () => appInfo || { app_id: 1 } };
    throw new Error("unexpected " + url);
  };
  return { handle: createLoginHandler({ fetchFn, db, auth, now: () => "NOW", appId: appInfo ? "123" : "" }), written, owners };
}
const user = (id) => ({ id, kakao_account: { profile: { nickname: "닉", thumbnail_image_url: "u" } } });

test("잘못된 요청은 400", async () => {
  const { handle } = setup({ kakao: user(1) });
  assert.strictEqual((await handle({})).code, 400);
  assert.strictEqual((await handle({ accessToken: "x" })).code, 400);
});
test("가짜 카카오 토큰은 401, 토큰 없음", async () => {
  const { handle } = setup({ kakao: null });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.code, 401); assert.strictEqual(r.json.token, undefined);
});
test("처음 가입: pending 문서 생성, 토큰 없음", async () => {
  const { handle, written } = setup({ kakao: user(111) });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.status, "pending"); assert.strictEqual(r.json.token, undefined);
  assert.strictEqual(written.kakao_111.status, "pending");
});
test("대기 중 재접속: 토큰 없음, 문서 덮어쓰지 않음", async () => {
  const { handle, written } = setup({ kakao: user(111), owners: { kakao_111: { status: "pending" } } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.status, "pending"); assert.strictEqual(r.json.token, undefined);
  assert.deepStrictEqual(written, {});
});
test("거절됨: 토큰 없음", async () => {
  const { handle } = setup({ kakao: user(111), owners: { kakao_111: { status: "rejected" } } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.status, "rejected"); assert.strictEqual(r.json.token, undefined);
});
test("알 수 없는 status 는 pending 취급", async () => {
  const { handle } = setup({ kakao: user(111), owners: { kakao_111: { status: "weird" } } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.status, "pending"); assert.strictEqual(r.json.token, undefined);
});
test("승인된 사장님: 토큰 발급(admin 아님)", async () => {
  const { handle } = setup({ kakao: user(111), owners: { kakao_111: { status: "approved" } } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.token, "TOKEN(kakao_111,{})"); assert.strictEqual(r.json.admin, false);
});
test("관리자: admin 클레임 토큰, owners 문서 만들지 않음", async () => {
  const { handle, written } = setup({ kakao: user(Number(ADMIN_ID.replace("kakao_", ""))) });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.json.token, `TOKEN(${ADMIN_ID},{"admin":true})`); assert.deepStrictEqual(written, {});
});
test("앱 ID 불일치면 401 (다른 앱 토큰 재사용 방지)", async () => {
  const { handle } = setup({ kakao: user(111), owners: { kakao_111: { status: "approved" } }, appInfo: { app_id: 999 } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.code, 401);
});
test("앱 ID 일치하면 통과", async () => {
  const { handle } = setup({ kakao: user(111), owners: { kakao_111: { status: "approved" } }, appInfo: { app_id: 123 } });
  const r = await handle({ accessToken: "a".repeat(30) });
  assert.strictEqual(r.code, 200); assert.ok(r.json.token);
});
