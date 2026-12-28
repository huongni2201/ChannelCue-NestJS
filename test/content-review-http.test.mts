// API /api/content-review: chạy server thật, không AI nào sẵn sàng nên không lượt nào được gửi đi.
import assert from "node:assert/strict";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { addIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { savePagePlan } from "../dist/backend/modules/social/social/page-plan.js";

const PLAN = {
  title: "Gu cà phê", angle: "hỏi thói quen", audience: "người pha tại nhà", goal: "bình luận",
  measure: "đếm sau 24 giờ", message: "mỗi người một gu", materials: "ảnh gói", keep: "",
};
const rawStatus = (port: number, url: string, headers: Record<string, string>) => new Promise<number>((ok, fail) => {
  http.get({ host: "127.0.0.1", port, path: url, headers }, (res) => { res.resume(); ok(res.statusCode!); }).on("error", fail);
});

test("API hội đồng: trạng thái, mở phiên, thao tác, mã lỗi và chặn từ Internet", withTestDb(async () => {
  const agy = process.env.AGY_PATH;
  process.env.AGY_PATH = path.join(tmpdir(), "khong-co-agy");
  await initializeStore();
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook" }];
  savePagePlan({ target: { accountId: "a1", type: "page", targetId: "p1", targetName: "Page" }, images: 0 });
  const [idea] = addIdeas([{ title: "Gu cà phê", angle: "hỏi thói quen", why: "", category: "tuong-tac", sources: [{ kind: "question", ref: "q", text: "khách hỏi" }] }]).added;
  updateIdea(idea.id, { status: "picked" });
  await flushDb();

  const server = await startMainServer();
  const api = async (url: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const res = await fetch(`${server.base}/api/content-review${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  try {
    const status = await api("/connections");
    assert.equal(status.status, 200);
    assert.deepEqual(status.body.confirmations, { codexNoCredit: false, claudeNoUsageCredits: false, agyNoCredits: false });
    assert.deepEqual(Object.values(status.body.ais).map((a: any) => a.ready), [false, false, false]);
    assert.equal((await api("/connections", { agyNoCredits: true }, "PUT")).body.confirmations.agyNoCredits, true);
    assert.equal((await api("/connections", { agyNoCredits: "có" }, "PUT")).status, 400);

    assert.equal((await api("/sessions", { ideaId: idea.id })).status, 400);
    const opened = await api("/sessions", { ideaId: idea.id, plan: PLAN });
    assert.equal(opened.status, 201);
    const { id } = opened.body.session;
    assert.deepEqual([opened.body.used, opened.body.running, opened.body.ideaChanged], [0, false, false]);
    assert.equal((await api("/sessions", { ideaId: idea.id, plan: PLAN })).status, 409);
    assert.equal((await api("/sessions/review_khongco")).status, 404);

    let revision = opened.body.session.revision;
    const act = async (action: object) => {
      const res = await api(`/sessions/${id}/actions`, { revision, ...action });
      if (res.status < 300) revision = res.body.session.revision;
      return res;
    };
    assert.equal((await api(`/sessions/${id}/actions`, { revision: revision + 5, type: "say", text: "cũ" })).status, 409);
    assert.equal((await act({ type: "lock", step: "content" })).status, 409);
    assert.equal((await act({ type: "publish" })).status, 400);
    assert.equal((await act({ type: "say", text: "a".repeat(2001) })).status, 400);
    assert.equal((await act({ type: "say", text: "Mình muốn giọng kể" })).body.turns[0].reply, "Mình muốn giọng kể");

    const asked = await act({ type: "ask", ai: "claude", text: "Sao?" });
    assert.deepEqual(asked.body.turns.at(-1) && [asked.body.turns.at(-1).status, asked.body.turns.at(-1).counted], ["error", false]);

    assert.equal((await act({ type: "run" })).status, 201);
    let view = (await api(`/sessions/${id}`)).body;
    for (let i = 0; view.running && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      view = (await api(`/sessions/${id}`)).body;
    }
    assert.equal(view.running, false);
    assert.equal(view.used, 0);
    assert.match(view.session.notice, /một nguồn/i);

    const tunnel = { "x-forwarded-for": "1.2.3.4" };
    for (const url of ["/api/content-review/connections", `/api/content-review/sessions/${id}`, "/api/content-review/sessions/..\\..\\..\\..\\chat-hub"]) {
      assert.equal(await rawStatus(server.port, url, tunnel), 403, url);
    }
  } finally {
    await server.close();
    if (agy === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = agy;
  }
}));
