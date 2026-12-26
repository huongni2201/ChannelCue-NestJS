// Nhấp đúp không gửi hai lệnh ghi; thử lại đăng nhập phải mở phiên mới chứ không nhận kết quả cũ.
import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";

let sent = 0;
axios.defaults.adapter = async (config) => ({ data: `{"n":${++sent}}`, status: 200, statusText: "OK", headers: {}, config });
const { api } = await import("../frontend/src/dashboard/api.ts");
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("lệnh ghi y hệt ngay sau đó dùng chung kết quả; phiên đăng nhập thì không", async () => {
  const save = () => api("POST", "/api/posts", { content: "x" });
  const [a, b] = await Promise.all([save(), save()]);
  await tick();
  assert.deepEqual([a, b, await save()], [{ n: 1 }, { n: 1 }, { n: 1 }]);

  const login = () => api("POST", "/api/login-sessions", { platform: "facebook" });
  const [c, d] = await Promise.all([login(), login()]);
  await tick();
  assert.deepEqual([c, d, await login()], [{ n: 2 }, { n: 2 }, { n: 3 }]);
});

test("Dừng → Bật lại → Dừng thật nhanh: cả ba lệnh đều được gửi (CC-014)", async () => {
  const before = sent;
  const pause = (automationPaused: boolean) => api("PATCH", "/api/settings", { automationPaused });
  for (const paused of [true, false, true]) { await pause(paused); await tick(); }
  assert.equal(sent - before, 3);
});
