// Kênh được lưu trước khi đăng nhập: đóng Chrome hay đăng nhập lỗi thì kênh vẫn còn.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { createAccount, updateAccount, getAccount } from "../dist/backend/modules/social/accounts/accounts.js";
import { aiAccounts } from "../dist/backend/modules/social/ai/webchat/pool.js";
import { openSession } from "../dist/backend/modules/social/social/browser-session.js";
import { startLoginSession, getLoginSession, openAccountBrowser } from "../dist/backend/modules/social/accounts/login.js";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  getDb().accounts = [];
  try { await fn(); } finally { await flushDb(); }
});
const pending = (platform: string) => createAccount({ platform, cookies: {}, extra: { profileId: `pf_${platform}` } }, { pending: true });

test("lưu kênh chờ không kèm hồ sơ thì tự cấp một hồ sơ", fresh(async () => {
  const { id } = createAccount({ platform: "tiktok", cookies: {} }, { pending: true });
  assert.match(getAccount(id).extra.profileId, /^pf_tiktok_/);
}));

test("lưu được kênh chưa có cookie; đăng nhập xong thì hết trạng thái chờ", fresh(async () => {
  assert.throws(() => createAccount({ platform: "tiktok", cookies: {} }), /không có cookie/);
  const { id } = pending("tiktok");
  assert.equal(getAccount(id).extra.pendingLogin, true);
  assert.equal(getAccount(id).statusText, "Chưa đăng nhập");
  await assert.rejects(openSession(getAccount(id)), /chưa đăng nhập/);

  updateAccount(id, { cookies: "sessionid=abc", extra: { profileId: "pf_tiktok", loginMode: "profile" } });
  assert.equal(getAccount(id).extra.pendingLogin, undefined);
  assert.equal(getAccount(id).statusText, "");
}));

test("kênh chưa đăng nhập không được tự chọn để chạy việc AI", fresh(async () => {
  pending("muse");
  assert.deepEqual(aiAccounts("muse"), []);
}));

test("đăng nhập trùng người dùng Facebook đã có: gộp vào kênh cũ, bỏ kênh chờ", fresh(async () => {
  const old = createAccount({ platform: "facebook", cookies: "c_user=1; xs=a", proxy: "1.2.3.4:8080" });
  const { id } = pending("facebook");
  const merged = updateAccount(id, { cookies: "c_user=1; xs=b", proxy: "", extra: { profileId: "pf_new" } });
  assert.equal(merged.id, old.id);
  assert.equal(getDb().accounts.length, 1);
  assert.equal(getAccount(old.id).cookies.xs, "b");
  assert.equal(getAccount(old.id).extra.profileId, "pf_new");
  assert.ok(getAccount(old.id).proxy, "proxy của kênh cũ phải còn");
}));

test("Chrome không mở được: kênh vẫn còn, thử lại dùng đúng kênh đó", fresh(async () => {
  // browserPath trỏ vào tệp không phải trình duyệt: mở lỗi ngay, không hiện cửa sổ nào.
  getDb().settings = { ...getDb().settings, browserPath: fileURLToPath(import.meta.url) };
  const failed = async (sessionId: string) => {
    for (let i = 0; i < 300 && getLoginSession(sessionId)?.status !== "error"; i++) await new Promise((done) => setTimeout(done, 50));
    assert.equal(getLoginSession(sessionId)?.status, "error");
  };
  const first = await startLoginSession({ platform: "tiktok", label: "Shop" });
  await failed(first.id);
  await failed((await startLoginSession({ accountId: first.accountId })).id);
  assert.deepEqual(getDb().accounts.map((a: { id: string; label: string }) => [a.id, a.label]), [[first.accountId, "Shop"]]);
}));

test("mở trình duyệt của kênh: chưa đăng nhập thì từ chối; mở lỗi thì nhả hồ sơ", fresh(async () => {
  getDb().settings = { ...getDb().settings, browserPath: fileURLToPath(import.meta.url) };
  await assert.rejects(openAccountBrowser("khong-co"), /không tìm thấy/);
  const { id } = pending("tiktok");
  await assert.rejects(openAccountBrowser(id), /Đăng nhập/);

  updateAccount(id, { cookies: "sessionid=abc", extra: { profileId: "pf_tiktok", loginMode: "profile" } });
  const launchFailed = (e: Error) => !/đang được dùng/.test(e.message);
  await assert.rejects(openAccountBrowser(id), launchFailed);
  await assert.rejects(openAccountBrowser(id), launchFailed);
}));

test("thêm tài khoản chỉ lưu, chưa mở Chrome; có sẵn hồ sơ để đăng nhập sau", fresh(async () => {
  await flushDb();
  const { base, close } = await startMainServer();
  try {
    const post = (body: object) => fetch(`${base}/api/accounts`, { method: "POST", body: JSON.stringify(body) });
    assert.notEqual((await post({ platform: "tiktok" })).status, 201);
    const res = await post({ platform: "tiktok", label: "Shop", pending: true });
    assert.equal(res.status, 201);
    const { id } = await res.json();
    const [saved] = await (await fetch(`${base}/api/accounts`)).json();
    assert.deepEqual([saved.id, saved.label, saved.statusText, saved.extraKeys.sort()], [id, "Shop", "Chưa đăng nhập", ["loginMode", "pendingLogin", "profileId"]]);
    assert.deepEqual(await (await fetch(`${base}/api/login-sessions`)).json(), []);
  } finally {
    await close();
  }
}));
