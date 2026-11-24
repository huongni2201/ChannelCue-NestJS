import fs from "node:fs";
import path from "node:path";
import { ROOT, getDb, saveDb, flushDb, log, tailLogs } from "./store.js";
import { listPlatforms, getPacks, getOp } from "./ops.js";
import * as orchestrator from "./orchestrator.js";
import * as tasks from "./tasks.js";
import { listAccounts, createAccount, updateAccount, deleteAccount, checkAccount, bulkImport, accountSecrets, getAccount, listJoinedGroups, listDestinations } from "./accounts.js";
import { runOp, tailRuns, runStats, bridgeStats } from "./runner.js";
import { takeNextTask, completeTask } from "./bridge.js";
import * as bridge from "./bridge.js";
import { listJobs, createJob, updateJob, deleteJob, runJob, isJobRunning, enqueueOp } from "./jobs.js";
import { id, nowIso, parseCookies } from "./util.js";
import { listPosts, createPost, updatePost, deletePost } from "./posts.js";
import { startLoginSession, listLoginSessions, getLoginSession, cancelLoginSession } from "./login.js";
import { profileInfo, removeProfile } from "./profiles.js";
import { queuePost, queueState, tick as publishTick } from "./publisher.js";
import { listJobs as listEngage, createJob as createEngage, stopJob as stopEngage, deleteJob as deleteEngage } from "./engage.js";
import { listCampaigns, createCampaign, updateCampaign, deleteCampaign, runCampaignNow, DEFAULT_AI_PROMPT } from "./campaigns.js";
import { createPost as browserPost, readGroupFeed, readPostComments } from "./browser.js";
import * as agent from "./agent.js";
import * as inbox from "./inbox.js";
import * as studio from "./studio.js";
import * as javis from "./javis.js";
import * as lab from "./lab.js";
import * as gop from "./gop.js";
import { MEDIA_DIR, gateways as revidGateways } from "./revid.js";
import * as leads from "./leads.js";
import * as outreach from "./outreach.js";
import * as mk from "./marketing.js";
import * as boot from "./boot.js";

const PUBLIC_DIR = path.join(ROOT, "public");
const CLIENT_DIR = path.join(ROOT, "dist", "client");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

const routes = [];
function route(method, pattern, handler) {
  // Chặn ngay lúc nạp module: hai route cùng method + cùng regex thì bản thứ hai
  // không bao giờ chạy (dispatch dừng ở match đầu). Đây chính là lỗi từng làm
  // /api/extension/sync và /api/custom-ops âm thầm mất phần chống trùng.
  const dup = routes.find((r) => r.method === method && r.pattern.source === pattern.source);
  if (dup) {
    throw new Error(
      `Route trùng: ${method} ${pattern.source} đã đăng ký trước đó. ` +
        `Xoá bản cũ hoặc đổi đường dẫn — bản thứ hai sẽ không bao giờ chạy.`,
    );
  }
  routes.push({ method, pattern, handler });
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "content-type": isJson ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

export function cors(req, res) {
  const origin = req.headers.origin || "";
  if (/^chrome-extension:\/\//.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-max-age", "600");
  }
}

async function readJson(req, limit = 64 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body quá lớn");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("JSON không hợp lệ");
  }
}

/* ------------------------------- API routes ------------------------------ */

export async function dashboardHealth() {
  const apps = await gop.trangThai();
  const ok = Object.values(apps).every((app) => app.ok);
  return { ok, name: "ChannelCue", at: nowIso(), pid: process.pid, tasks: await boot.status(), queue: await tasks.queueCounts(), apps };
}

export async function dashboardState() {
  const d = getDb();
  const platforms = listPlatforms({ customOps: d.customOps });
  const accounts = listAccounts();
  return {
    at: nowIso(),
    settings: { ...d.settings, revidapiKey: d.settings.revidapiKey ? "đã nhập" : "" },
    platforms,
    accounts,
    jobs: listJobs().map((j) => ({ ...j, running: isJobRunning(j.id) })),
    stats: await runStats(),
    bridge: bridgeStats(),
    logs: tailLogs(60),
    posts: listPosts(),
  };
}

// Direct login (method 2): a real Chrome window with a dedicated persistent
// profile per channel. The window is opened by the server, the user signs in
// normally, and we capture the resulting cookies into a new account.
route("POST", /^\/api\/login-sessions$/, async (req) => {
  const body = await readJson(req);
  if (!body.platform) throw new Error("thiếu platform");
  return startLoginSession({ platform: body.platform, label: body.label, proxy: body.proxy });
});

route("GET", /^\/api\/login-sessions$/, async () => listLoginSessions());

route("GET", /^\/api\/login-sessions\/([\w-]+)$/, async (_req, [sid]) => {
  const s = getLoginSession(sid);
  if (!s) return { status: 404, body: { error: "không tìm thấy phiên" } };
  return s;
});

route("POST", /^\/api\/login-sessions\/([\w-]+)\/cancel$/, async (_req, [sid]) => cancelLoginSession(sid));

route("GET", /^\/api\/profiles\/([\w.-]+)$/, async (_req, [pid]) => profileInfo(pid));

route("DELETE", /^\/api\/profiles\/([\w.-]+)$/, async (_req, [pid]) => ({ removed: removeProfile(pid) }));

route("GET", /^\/api\/ops$/, async () => {
  const d = getDb();
  return getPacks({ customOps: d.customOps });
});

route("GET", /^\/api\/ops\/([\w-]+)\/([\w.-]+)$/, async (_req, [platform, opId]) => {
  const d = getDb();
  const op = getOp(platform, opId, { customOps: d.customOps });
  if (!op) return { status: 404, body: { error: "không tìm thấy op" } };
  return op;
});

route("GET", /^\/api\/accounts$/, async (req) => {
  const url = new URL(req.url, "http://x");
  return listAccounts({ platform: url.searchParams.get("platform") || undefined });
});

route("POST", /^\/api\/accounts$/, async (req) => {
  const body = await readJson(req);
  const account = createAccount(body);
  return { status: 201, body: account };
});

route("POST", /^\/api\/accounts\/bulk$/, async (req) => {
  const body = await readJson(req);
  return bulkImport(body);
});

route("PATCH", /^\/api\/accounts\/([\w-]+)$/, async (req, [accountId]) => {
  const body = await readJson(req);
  return updateAccount(accountId, body);
});

route("DELETE", /^\/api\/accounts\/([\w-]+)$/, async (_req, [accountId]) => deleteAccount(accountId));

route("GET", /^\/api\/accounts\/([\w-]+)\/secrets$/, async (_req, [accountId]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  return accountSecrets(account);
});

route("GET", /^\/api\/accounts\/([\w-]+)\/destinations$/, async (req, [accountId]) => {
  const cached = new URL(req.url, "http://x").searchParams.get("cached") === "1";
  return listDestinations(accountId, { cached });
});

route("GET", /^\/api\/accounts\/([\w-]+)\/groups$/, async (req, [accountId]) => {
  const q = new URL(req.url, "http://x").searchParams;
  const actAs = q.get("actAs") || "";
  if (q.get("cached") === "1") {
    const account = getAccount(accountId);
    if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
    const empty = { groups: [], hasMore: false, at: null };
    return actAs ? account.pageGroupsCache?.[actAs] || empty : account.groupsCache || empty;
  }
  return listJoinedGroups(accountId, { actAs });
});

route("GET", /^\/api\/campaign-prompt$/, async () => ({ prompt: DEFAULT_AI_PROMPT }));
const headless = () => getDb().settings.browserHeadless !== false;
const feedCache = new Map();
route("GET", /^\/api\/accounts\/([\w-]+)\/group-feed\/(\d+)$/, async (req, [accountId, gid]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const q = new URL(req.url, "http://x").searchParams;
  const actAs = q.get("actAs") || "";
  // Một lượt đọc mất ~40–60 giây: bấm lại / mở lại trang thì nhập vào lượt đang
  // chạy, kết quả giữ 5 phút để không mở trình duyệt nền liên tục.
  const key = `${accountId}:${gid}:${actAs}`;
  const hit = feedCache.get(key);
  if (hit && (hit.promise || (q.get("fresh") !== "1" && Date.now() - hit.at < 300_000))) {
    return { posts: hit.posts || (await hit.promise), cachedAt: hit.at ? new Date(hit.at).toISOString() : null };
  }
  const entry = { promise: readGroupFeed(account, gid, { limit: 15, actAs, headless: headless() }) };
  feedCache.set(key, entry);
  try {
    entry.posts = await entry.promise;
    entry.at = Date.now();
    return { posts: entry.posts };
  } catch (err) {
    feedCache.delete(key);
    throw err;
  } finally {
    delete entry.promise;
  }
});
route("GET", /^\/api\/accounts\/([\w-]+)\/post-comments$/, async (req, [accountId]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const q = new URL(req.url, "http://x").searchParams;
  const url = q.get("url") || "";
  if (!/^https:\/\/(www|m|web)\.facebook\.com\//.test(url)) return { status: 400, body: { error: "link bài không hợp lệ" } };
  return { comments: await readPostComments(account, url, { actAs: q.get("actAs") || "", headless: headless() }) };
});

route("GET", /^\/api\/posts$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  return listPosts({ from: q.get("from"), to: q.get("to") });
});
route("POST", /^\/api\/posts$/, async (req) => {
  const post = createPost(await readJson(req));
  setTimeout(publishTick, 500);
  return post;
});
route("POST", /^\/api\/posts\/([\w-]+)\/publish$/, async (req, [postId]) => {
  const { onlyFailed = false } = await readJson(req).catch(() => ({}));
  return queuePost(postId, { onlyFailed });
});
route("GET", /^\/api\/queue$/, async () => queueState());
// Dry run: open the composer and type, but don't click Post. Returns a screenshot path.
route("POST", /^\/api\/test-post$/, async (req) => {
  const { accountId, type, targetId, text } = await readJson(req);
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const r = await browserPost(account, { type, targetId }, { text: text || "thử", dryRun: true });
  return { ...r, shot: r.shot ? String(r.shot).split("/data/")[1] : "" };
});
route("GET", /^\/api\/campaigns$/, async () => listCampaigns());
route("POST", /^\/api\/campaigns$/, async (req) => createCampaign(await readJson(req)));
route("PATCH", /^\/api\/campaigns\/([\w-]+)$/, async (req, [cid]) => updateCampaign(cid, await readJson(req)));
route("DELETE", /^\/api\/campaigns\/([\w-]+)$/, async (_req, [cid]) => deleteCampaign(cid));
route("POST", /^\/api\/campaigns\/([\w-]+)\/run$/, async (_req, [cid]) => runCampaignNow(cid));
route("GET", /^\/api\/engage$/, async () => listEngage());
route("POST", /^\/api\/engage$/, async (req) => createEngage(await readJson(req)));
route("POST", /^\/api\/engage\/([\w-]+)\/stop$/, async (_req, [jid]) => stopEngage(jid));
route("DELETE", /^\/api\/engage\/([\w-]+)$/, async (_req, [jid]) => deleteEngage(jid));
// Săn khách (Lead Radar rút gọn): quét feed nhóm → lọc từ khoá → bắt SĐT → lead + CSV.
route("GET", /^\/api\/leads$/, async (req) => leads.listLeads({ status: new URL(req.url, "http://x").searchParams.get("status"), q: new URL(req.url, "http://x").searchParams.get("q") }));
route("GET", /^\/api\/leads\/export\.csv$/, async () => ({ status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="leads.csv"' }, body: leads.leadsCsv() }));
route("GET", /^\/api\/lead-scans$/, async () => leads.listScans());
route("POST", /^\/api\/lead-scans$/, async (req) => leads.scanGroup(await readJson(req)));
route("PATCH", /^\/api\/leads\/([\w-]+)$/, async (req, [lid]) => leads.updateLead(lid, await readJson(req)));
route("DELETE", /^\/api\/leads\/([\w-]+)$/, async (_req, [lid]) => leads.deleteLead(lid));

// Nhắn tin chăm khách (Lead Outreach): lead → soạn tin → duyệt → extension gửi.
route("GET", /^\/api\/outreach$/, async (req) => {
  const u = new URL(req.url, "http://x");
  return {
    ok: true,
    items: outreach.listItems({ status: u.searchParams.get("status"), q: u.searchParams.get("q"), limit: u.searchParams.get("limit") }),
    stats: outreach.stats(),
    settings: outreach.getSettings(),
  };
});
route("GET", /^\/api\/outreach\/stats$/, async () => outreach.stats());
route("GET", /^\/api\/outreach\/settings$/, async () => outreach.getSettings());
route("PATCH", /^\/api\/outreach\/settings$/, async (req) => outreach.saveSettings(await readJson(req)));
route("GET", /^\/api\/outreach\/export\.csv$/, async () => ({
  status: 200,
  headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="tin-nhan.csv"' },
  body: outreach.outreachCsv(),
}));
route("POST", /^\/api\/outreach\/draft$/, async (req) => outreach.draftBatch(await readJson(req)));
route("POST", /^\/api\/outreach\/preview$/, async (req) => {
  const body = await readJson(req);
  const lead = body.lead || getDb().leads?.find((l) => l.id === body.leadId) || {};
  return { ok: true, variants: outreach.previewTemplate(body.template, lead, Number(body.n) || 3) };
});
route("GET", /^\/api\/cham-soc$/, async () => (await import("./cham-soc.js")).careState());
route("POST", /^\/api\/cham-soc$/, async (req) => (await import("./cham-soc.js")).setCareMode((await readJson(req)).mode));
route("GET", /^\/api\/duyet$/, async () => { const c = await import("./cham-soc.js"); return { ...c.careState(), items: c.listPending() }; });
route("POST", /^\/api\/duyet\/([\w:-]+)\/ok$/, async (req, [k]) => (await import("./cham-soc.js")).approvePending(k, await readJson(req).catch(() => ({}))));
route("POST", /^\/api\/duyet\/([\w:-]+)\/bo$/, async (req, [k]) => (await import("./cham-soc.js")).rejectPending(k));
route("POST", /^\/api\/outreach\/approve$/, async (req) => ({ ok: true, items: outreach.approve((await readJson(req)).ids) }));
route("POST", /^\/api\/outreach\/skip$/, async (req) => ({ ok: true, items: outreach.skip((await readJson(req)).ids) }));
// Extension hỏi "có tin nào cần gửi không" → server cắt đúng phần hạn mức còn lại.
route("POST", /^\/api\/outreach\/claim$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, ...outreach.claimSendable({ accountId: body.accountId || null, limit: body.limit }) };
});
route("POST", /^\/api\/outreach\/sent$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, item: outreach.markSent(body.id, { threadUrl: body.threadUrl }) };
});
route("POST", /^\/api\/outreach\/failed$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, item: outreach.markFailed(body.id, body.error) };
});
route("POST", /^\/api\/outreach\/release$/, async () => ({ ok: true, released: outreach.releaseStale() }));
// Gửi thật một tin đã duyệt: xếp vào hàng đợi bridge để extension gửi.
route("POST", /^\/api\/outreach\/send$/, async (req) => {
  const body = await readJson(req);
  if (!body.id) throw new Error("thiếu id tin nhắn");
  return { ok: true, ...(await outreach.queueSend(body.id, { accountId: body.accountId || null })) };
});
route("PATCH", /^\/api\/outreach\/([\w-]+)$/, async (req, [idm]) => ({ ok: true, item: outreach.updateItem(idm, await readJson(req)) }));
route("DELETE", /^\/api\/outreach\/([\w-]+)$/, async (_req, [idm]) => ({ ok: true, removed: outreach.remove(idm) }));

/* ---------------------- Marketing công cụ group Facebook ------------------- */
// Cùng một hàng đợi browser với publisher → mỗi lúc chỉ một thao tác trình duyệt.
// /api/leads (unified) vẫn là danh sách khách chính; /api/mk/leads chỉ lọc theo radar.
route("GET", /^\/api\/mk\/rotations$/, async () => mk.listRotations());
route("POST", /^\/api\/mk\/rotations$/, async (req) => mk.saveRotation(await readJson(req)));
route("DELETE", /^\/api\/mk\/rotations\/([\w-]+)$/, async (_req, [x]) => mk.deleteRotation(x));
route("POST", /^\/api\/mk\/rotations\/([\w-]+)\/(start|pause|reset|retry)$/, async (_req, [x, a]) => mk.controlRotation(x, a));
route("POST", /^\/api\/mk\/approvals$/, async (req) => { const b = await readJson(req); return mk.checkApprovals(b.accountId, b.groupIds); });
route("GET", /^\/api\/mk\/radars$/, async () => mk.listRadars());
route("POST", /^\/api\/mk\/radars$/, async (req) => mk.saveRadar(await readJson(req)));
route("DELETE", /^\/api\/mk\/radars\/([\w-]+)$/, async (_req, [x]) => mk.deleteRadar(x));
route("POST", /^\/api\/mk\/radars\/([\w-]+)\/run$/, async (_req, [x]) => mk.runRadarNow(x));
route("GET", /^\/api\/mk\/leads$/, async (_req, _m, url) => mk.listLeads({ status: url?.searchParams?.get("status") || "" }));
route("PATCH", /^\/api\/mk\/leads\/([\w-]+)$/, async (req, [x]) => mk.updateLead(x, await readJson(req)));
route("POST", /^\/api\/mk\/leads\/([\w-]+)\/rewrite$/, async (_req, [x]) => mk.rewriteLead(x));
route("POST", /^\/api\/mk\/leads\/([\w-]+)\/send$/, async (req, [x]) => mk.sendLeadReply(x, await readJson(req)));
route("GET", /^\/api\/mk\/bumps$/, async () => mk.listBumps());
route("POST", /^\/api\/mk\/bumps$/, async (req) => mk.saveBump(await readJson(req)));
route("DELETE", /^\/api\/mk\/bumps\/([\w-]+)$/, async (_req, [x]) => mk.deleteBump(x));
route("POST", /^\/api\/mk\/bumps\/([\w-]+)\/run$/, async (_req, [x]) => mk.runBumpNow(x));
route("GET", /^\/api\/mk\/groupscans$/, async () => mk.listGroupScans());
route("POST", /^\/api\/mk\/groupsearch$/, async (req) => { const b = await readJson(req); return mk.startGroupSearch(b.accountId, b.q); });
route("POST", /^\/api\/mk\/keywordscan$/, async (req) => { const b = await readJson(req); return mk.startKeywordScan(b.accountId, b.groups, b.keywords); });
route("POST", /^\/api\/mk\/groups\/join$/, async (req) => { const b = await readJson(req); return mk.joinGroups(b.accountId, b.groups, { dryRun: !!b.dryRun }); });
route("GET", /^\/api\/mk\/badges$/, async () => mk.marketingBadges());

/* --------------------------- Bảng điều phối hợp nhất ----------------------- */
// Gom việc từ MỌI nguồn (người bấm, trợ lý AI, lịch hẹn giờ) về một danh sách
// để người vận hành thấy ngay "lúc này hệ thống định làm gì". Chỉ đọc.
route("GET", /^\/api\/orchestrator$/, async (_req, _p, url) => {
  const q = url.searchParams;
  return orchestrator.board({
    who: q.get("who") || "",
    kind: q.get("kind") || "",
    limit: Math.min(500, Math.max(1, Number(q.get("limit")) || 200)),
  });
});
route("GET", /^\/api\/orchestrator\/next$/, async () => ({ ok: true, next: orchestrator.nextUp() }));
route("GET", /^\/api\/orchestrator\/badges$/, async () => orchestrator.badges());

/* --------------------- Hàng đợi công việc thống nhất ---------------------- */
// Một hàng đợi duy nhất cho MỌI việc: người bấm, AI tự quyết, lịch hẹn. Việc do
// AI tạo mang createdBy="ai" để người vận hành luôn phân biệt được ai đã ra lệnh.

route("GET", /^\/api\/tasks$/, async (_req, _p, url) => {
  const q = url.searchParams;
  const st = q.get("status");
  return {
    ok: true,
    tasks: await tasks.listTasks({
      status: st ? st.split(",").map((x) => x.trim()).filter(Boolean) : undefined,
      createdBy: q.get("createdBy") || undefined,
      kind: q.get("kind") || undefined,
      accountId: q.get("accountId") || undefined,
      live: q.get("live") === "1",
      limit: Math.min(500, Math.max(1, Number(q.get("limit")) || 100)),
    }),
    locks: await tasks.accountLockSnapshot(),
    at: new Date().toISOString(),
  };
});

// Đặt trước /api/tasks/:id để không bị route tham số nuốt mất.
route("GET", /^\/api\/tasks\/stats$/, async () => ({
  ok: true,
  ...(await tasks.stats()),
  loop: tasks.tickerStats().loop,
  tickers: tasks.tickerStats().rows,
  handlers: tasks.handlerNames(),
}));

route("POST", /^\/api\/tasks$/, async (req) => {
  const body = await readJson(req);
  if (!body?.what || !body?.kind) return { status: 400, body: { error: "cần kind và what" } };
  const t = await tasks.enqueue({
    kind: body.kind,
    what: body.what,
    createdBy: body.createdBy,
    priority: body.priority,
    accountId: body.accountId,
    platform: body.platform,
    payload: body.payload,
    notBefore: body.notBefore,
    refOf: body.refOf,
    maxAttempts: body.maxAttempts,
  });
  return { status: 201, body: { ok: true, task: t } };
});

// Xếp một lượt chạy op vào hàng đợi (thay vì gọi thẳng runner) — đây là đường
// đi có khoá kênh và có thử lại, dùng được cả cho người và cho AI.
route("POST", /^\/api\/tasks\/op$/, async (req) => {
  const b = await readJson(req);
  const t = await enqueueOp({
    accountId: b?.accountId,
    platform: b?.platform,
    opId: b?.opId,
    params: b?.params,
    createdBy: b?.createdBy,
    priority: b?.priority,
    what: b?.what,
    notBefore: b?.notBefore,
    refOf: b?.refOf,
  });
  return { status: 201, body: { ok: true, task: t } };
});

route("GET", /^\/api\/tasks\/([A-Za-z0-9_-]+)$/, async (_req, [taskId]) => {
  const t = await tasks.getTask(taskId);
  if (!t) return { status: 404, body: { error: "không tìm thấy việc" } };
  return { ok: true, task: t };
});

route("POST", /^\/api\/tasks\/([A-Za-z0-9_-]+)\/cancel$/, async (req, [taskId]) => {
  const body = await readJson(req).catch(() => ({}));
  const r = await tasks.cancelTask(taskId, { reason: body?.reason || "người dùng huỷ" });
  if (!r.ok) return { status: 409, body: r };
  return { ok: true, task: r.task };
});

// Chạy ngay một lượt bộ thực thi — dùng cho nút "chạy ngay" và cho test.
route("POST", /^\/api\/tasks\/drain$/, async (req) => {
  const body = await readJson(req).catch(() => ({}));
  const max = Math.min(20, Math.max(1, Number(body?.max) || 5));
  return { ok: true, ...(await tasks.drain({ max })) };
});

route("POST", /^\/api\/tasks\/tick$/, async () => ({ ok: true, ...tasks.tickNow() }));

/* ------------------------- API cho extension Chrome ------------------------ */
// Extension quét ngay trong tab đang đăng nhập → đẩy lead về đây.
route("POST", /^\/api\/extension\/leads$/, async (req) => leads.ingestLeads(await readJson(req)));
// Ghi chú: /api/extension/sync và /api/custom-ops trước đây bị đăng ký HAI lần;
// bản thứ hai (có chống trùng tài khoản và dedupe op) không bao giờ chạy vì
// dispatch dừng ở match đầu tiên. Nay chỉ còn một bản duy nhất ở mục
// "extension companion endpoints" bên dưới — sửa ở đó, đừng thêm lại ở đây.
route("GET", /^\/api\/extension\/status$/, async () => {
  const db = getDb();
  const conn = bridge.connection();
  return {
    ok: true,
    // UI (public/chamkhach.js) dựa vào cờ này để biết extension còn sống hay không.
    connected: conn.connected,
    connection: conn,
    leads: (db.leads || []).length,
    scans: (db.leadScans || []).length,
    customOps: (db.customOps || []).length,
    outreach: outreach.stats(),
    lastScan: (db.leadScans || [])[0] || null,
  };
});
route("GET", /^\/api\/brain$/, async () => javis.brain());
route("POST", /^\/api\/brain\/notes$/, async (req) => javis.saveNote(await readJson(req)));
route("DELETE", /^\/api\/brain\/notes\/([\w-]+)$/, async (_r, [x]) => javis.deleteNote(x));
route("POST", /^\/api\/brain\/skills$/, async (req) => javis.saveSkill(await readJson(req)));
route("DELETE", /^\/api\/brain\/skills\/([\w-]+)$/, async (_r, [x]) => javis.deleteSkill(x));
route("PATCH", /^\/api\/brain\/chatbot$/, async (req) => javis.saveChatbot(await readJson(req)));
route("POST", /^\/api\/write$/, async (req) => javis.write(await readJson(req)));
route("GET", /^\/api\/business$/, async () => lab.getBusiness());
route("PATCH", /^\/api\/business$/, async (req) => lab.saveBusiness(await readJson(req)));
route("GET", /^\/api\/lab\/status$/, async () => lab.status());
route("GET", /^\/api\/research$/, async () => lab.listResearch());
route("POST", /^\/api\/research$/, async (req) => lab.startResearch(await readJson(req)));
route("DELETE", /^\/api\/research\/([\w-]+)$/, async (_r, [x]) => lab.deleteResearch(x));
route("GET", /^\/api\/lab\/videos$/, async () => lab.listVideos());
route("POST", /^\/api\/lab\/videos$/, async (req) => lab.addVideo(await readJson(req)));
route("DELETE", /^\/api\/lab\/videos\/([\w-]+)$/, async (_r, [x]) => lab.deleteVideo(x));
route("POST", /^\/api\/lab\/videos\/([\w-]+)\/remake$/, async (req, [x]) => lab.remakeScript(x, await readJson(req)));
route("POST", /^\/api\/lab\/videos\/([\w-]+)\/render$/, async (req, [x]) => lab.renderRemake(x, await readJson(req)));
route("POST", /^\/api\/chatbot\/test$/, async (req) => javis.chatTest(await readJson(req)));
route("GET", /^\/api\/studio\/catalog$/, async () => studio.catalog());
route("POST", /^\/api\/media\/upload$/, async (req) => {
  const { dataUrl } = await readJson(req);
  const m = /^data:(?:image|video)\/(png|jpe?g|webp|mp4);base64,(.+)$/.exec(dataUrl || "");
  if (!m) throw new Error("chỉ nhận ảnh PNG, JPG, WEBP hoặc video MP4");
  const buf = Buffer.from(m[2], "base64");
  if (m[1] === "mp4" ? buf.length > 45e6 : buf.length > 15e6) throw new Error(m[1] === "mp4" ? "video quá 45MB" : "ảnh quá 15MB");
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const name = `${id("up")}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
  fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
  return { url: `/media/${name}` };
});
route("POST", /^\/api\/studio\/upload$/, async (req) => studio.uploadRef(await readJson(req)));
route("GET", /^\/api\/studio$/, async () => studio.list());
route("POST", /^\/api\/studio$/, async (req) => studio.create(await readJson(req)));
route("DELETE", /^\/api\/studio\/([\w-]+)$/, async (_r, [x]) => studio.remove(x));
route("GET", /^\/api\/hooks$/, async () => ({ events: studio.EVENTS, hooks: studio.hooks() }));
route("POST", /^\/api\/hooks$/, async (req) => studio.saveHook(await readJson(req)));
route("POST", /^\/api\/hooks\/([\w-]+)\/test$/, async (_r, [x]) => studio.testHook(x));
route("DELETE", /^\/api\/hooks\/([\w-]+)$/, async (_r, [x]) => studio.deleteHook(x));
route("GET", /^\/api\/remarketing\/audience$/, async (req) => { const q = new URL(req.url, "http://x").searchParams; return javis.audience({ days: q.get("days") || 0, platform: q.get("platform") || "" }); });
route("POST", /^\/api\/remarketing\/preview$/, async (req) => javis.preview(await readJson(req)));
route("GET", /^\/api\/remarketing\/runs$/, async () => javis.runs());
route("POST", /^\/api\/remarketing\/runs$/, async (req) => javis.startRun(await readJson(req)));
route("POST", /^\/api\/remarketing\/runs\/([\w-]+)\/stop$/, async (_r, [x]) => javis.stopRun(x));
route("GET", /^\/api\/revidapi$/, async () => {
  const { creds } = await import("./revid.js");
  const M = await import("./models.js");
  const c = creds();
  const cat = await M.catalog();
  const d = await M.defaults();
  return {
    base: c.base, keySource: c.keySource, hasKey: !!c.key,
    balance: cat.balance, balanceVnd: cat.balanceVnd, vndPerCredit: cat.vndPerCredit,
    models: cat.chat.map((m) => m.id),
    modelList: cat.chat.map((m) => ({ id: m.id, name: m.name, free: m.free, creditsTurn: m.turnCredits, available: m.available })),
    defaults: d,
    stale: cat.errors.length > 0,
    fetchedAt: cat.fetchedAt,
  };
});

/** Danh mục + bảng giá đầy đủ (chat/ảnh/video) đọc live, kèm tình trạng cache. */
// ── chẩn đoán hai cổng RevidAPI (cổng bán vs cổng nguồn AI) ───────────────
// Không tốn credit: chỉ đọc danh mục/số dư và một POST rỗng bị từ chối trước
// khi trừ tiền. Dùng khi "AI không chạy" để biết ngay là do key, do cổng, hay
// do hết lượt miễn phí.
route("GET", /^\/api\/revid\/gateways$/, async () => revidGateways());

route("POST", /^\/api\/revid\/reset-free-tier$/, async () => {
  const M = await import("./models.js");
  M.clearFreeTierExhausted();
  return { ok: true, freeTierExhausted: M.freeTierExhausted(), note: "Đã xoá cờ hết lượt miễn phí; lần gọi tới sẽ thử lại model miễn phí." };
});

route("GET", /^\/api\/models(?:\/(\w+))?$/, async (req, [kind]) => {
  const M = await import("./models.js");
  const cat = await M.catalog();   // phải await trước khi đọc status (tránh race)
  const st = M.status();
  const out = { status: st, vndPerCredit: cat.vndPerCredit, balance: cat.balance, balanceVnd: cat.balanceVnd, defaults: await M.defaults(), stale: cat.errors.length > 0, fetchedAt: cat.fetchedAt };
  if (kind === "chat" || kind === "image" || kind === "video") {
    out.kind = kind;
    out.list = await M.priceTable(kind);
    out.raw = cat[kind];
  } else { out.counts = { chat: cat.chat.length, image: cat.image.length, video: cat.video.length }; }
  return out;
});
route("GET", /^\/api\/inbox$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  return inbox.listInbox({ platform: q.get("platform") || "", status: q.get("status") || "", accountId: q.get("accountId") || "" });
});
route("POST", /^\/api\/inbox\/refresh\/([\w-]+)$/, async (_r, [aid]) => inbox.refreshAccount(aid));
route("PATCH", /^\/api\/inbox\/([\w-]+)$/, async (req, [iid]) => inbox.updateItem(iid, await readJson(req)));
route("POST", /^\/api\/inbox\/([\w-]+)\/suggest$/, async (_r, [iid]) => inbox.suggestReply(iid));
route("POST", /^\/api\/inbox\/([\w-]+)\/reply$/, async (req, [iid]) => inbox.sendReply(iid, (await readJson(req)).text));
route("GET", /^\/api\/agent$/, async () => agent.agentStatus());
route("PATCH", /^\/api\/agent$/, async (req) => agent.updateAgentSettings(await readJson(req)));
// Gọi MỘT tool đơn lẻ ngoài một lượt chạy AI — để vận hành tay và để test.
// Không đụng hạn mức của lượt chạy; tool tự kiểm hạn mức của nó.
route("GET", /^\/api\/agent\/tools$/, async () => ({ tools: agent.__toolNames(), count: agent.__toolNames().length }));

route("POST", /^\/api\/agent\/tools\/([a-z_]+)$/, async (req, [name]) => {
  const body = await readJson(req).catch(() => ({}));
  const args = body?.args ?? body ?? {};
  const at = Date.now();
  const result = await agent.__runTool(name, args, { id: "manual", credits: 0 });
  return { tool: name, ok: true, ms: Date.now() - at, result };
});

route("GET", /^\/api\/agent\/runs$/, async () => agent.listRuns());
route("POST", /^\/api\/agent\/runs$/, async (req) => agent.startRun((await readJson(req)).goal));
route("POST", /^\/api\/agent\/runs\/([\w-]+)\/stop$/, async (_r, [rid]) => agent.stopRun(rid));
route("DELETE", /^\/api\/agent\/runs\/([\w-]+)$/, async (_r, [rid]) => agent.deleteRun(rid));
route("GET", /^\/api\/agent\/tasks$/, async () => agent.listTasks());
route("POST", /^\/api\/agent\/tasks$/, async (req) => agent.saveTask(await readJson(req)));
route("DELETE", /^\/api\/agent\/tasks\/([\w-]+)$/, async (_r, [tid]) => agent.deleteTask(tid));
route("GET", /^\/api\/guard$/, async () => { const g = await import("./guard.js"); const d = getDb(); return { caps: g.caps(), accounts: d.accounts.map((a) => ({ id: a.id, label: a.label, blockedUntil: a.blockedUntil || null, last24h: (d.actionLog || []).filter((x) => x.accountId === a.id && Date.now() - Date.parse(x.at) < 86400000).length })) }; });
route("POST", /^\/api\/guard\/([\w-]+)\/unblock$/, async (_r, [aid]) => (await import("./guard.js")).clearBlock(aid));
route("POST", /^\/api\/posts\/([\w-]+)\/approve$/, async (_req, [postId]) => {
  const post = (getDb().posts || []).find((p) => p.id === postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  if (post.status !== "review") throw new Error("bài này không ở trạng thái chờ duyệt");
  const late = !post.scheduledAt || Date.parse(post.scheduledAt) < Date.now();
  return updatePost(postId, { status: "scheduled", scheduledAt: late ? new Date(Date.now() + 60_000).toISOString() : post.scheduledAt });
});

// Accounts that share an IP: no proxy, or the same proxy on several accounts of one platform.
route("GET", /^\/api\/accounts\/risk$/, async () => {
  const groups = {};
  for (const a of getDb().accounts) (groups[`${a.platform}|${a.proxy || ""}`] ||= []).push(a);
  const warnings = [];
  for (const [key, list] of Object.entries(groups)) {
    const [platform, proxy] = key.split("|");
    if (list.length < 2) continue;
    warnings.push({ platform, proxy: proxy ? proxy.replace(/\/\/[^@]*@/, "//***@") : "", noProxy: !proxy, accounts: list.map((a) => ({ id: a.id, label: a.label })) });
  }
  return { warnings };
});

route("PATCH", /^\/api\/posts\/([\w-]+)$/, async (req, [postId]) => {
  const post = updatePost(postId, await readJson(req));
  setTimeout(publishTick, 500);
  return post;
});
route("DELETE", /^\/api\/posts\/([\w-]+)$/, async (_req, [postId]) => deletePost(postId));

route("POST", /^\/api\/accounts\/([\w-]+)\/check$/, async (_req, [accountId]) => checkAccount(accountId));

route("POST", /^\/api\/run$/, async (req) => {
  const body = await readJson(req);
  if (!body.accountId) throw new Error("thiếu accountId");
  if (!body.opId) throw new Error("thiếu opId");
  return runOp({ accountId: body.accountId, opId: body.opId, params: body.params || {}, source: "ui", mode: body.mode === "browser" ? "browser" : "server" });
});

route("POST", /^\/api\/run\/bulk$/, async (req) => {
  const body = await readJson(req);
  const { opId, params = {}, accountIds = [], stopOnError = false } = body;
  const results = [];
  for (const accountId of accountIds) {
    const rec = await runOp({ accountId, opId, params, source: "ui", mode: body.mode === "browser" ? "browser" : "server" });
    results.push({ accountId, ok: rec.ok, status: rec.status, error: rec.error || null, runId: rec.id });
    if (!rec.ok && stopOnError) break;
  }
  return { total: results.length, ok: results.filter((r) => r.ok).length, results };
});

route("GET", /^\/api\/jobs$/, async () => listJobs());

route("POST", /^\/api\/jobs$/, async (req) => {
  const body = await readJson(req);
  return { status: 201, body: {
    ...createJob(body),
    effectiveOp: getOp(body.platform, body.opId, { customOps: getDb().customOps })?.label || body.opId,
  } };
});

route("PATCH", /^\/api\/jobs\/([\w-]+)$/, async (req, [jobId]) => {
  const body = await readJson(req);
  return updateJob(jobId, body);
});

route("DELETE", /^\/api\/jobs\/([\w-]+)$/, async (_req, [jobId]) => deleteJob(jobId));

route("POST", /^\/api\/jobs\/([\w-]+)\/run$/, async (_req, [jobId]) => runJob(jobId, { source: "ui" }));

route("PATCH", /^\/api\/settings$/, async (req) => {
  const body = await readJson(req);
  const d = getDb();
  for (const key of ["runDelayMs", "requestTimeoutMs", "maxLogs"]) {
    if (body[key] !== undefined) d.settings[key] = Math.max(0, Number(body[key]));
  }
  if (body.maxLogs) d.settings.maxLogs = Math.max(50, Number(body.maxLogs));
  if (body.accountHourlyCap !== undefined) d.settings.accountHourlyCap = Math.min(30, Math.max(1, Number(body.accountHourlyCap) || 6));
  if (body.accountDailyCap !== undefined) d.settings.accountDailyCap = Math.min(100, Math.max(1, Number(body.accountDailyCap) || 25));
  if (body.revidapiKey !== undefined) d.settings.revidapiKey = String(body.revidapiKey).trim();
  saveDb();
  log("info", "Đã cập nhật cài đặt");
  return { ...d.settings, revidapiKey: d.settings.revidapiKey ? "đã nhập" : "" };
});

/* -------------------------- extension browser bridge ---------------------- */

route("GET", /^\/api\/bridge\/next$/, async (req) => {
  const url = new URL(req.url, "http://x");
  const platform = url.searchParams.get("platform") || null;
  // Extension hỏi việc = còn sống. Ghi lại để UI biết đang kết nối hay không.
  bridge.touch(platform);
  const task = takeNextTask(platform || undefined, url.searchParams.get("kind") || null);
  return task ? { task: { ...task, request: task.request } } : { task: null };
});

route("POST", /^\/api\/bridge\/result$/, async (req) => {
  const body = await readJson(req);
  if (!body.taskId) throw new Error("thiếu taskId");
  const task = completeTask(body.taskId, body.result || { ok: false, error: "empty result" });
  if (!task) return { ok: false, error: "task không tồn tại" };
  // Việc gửi tin nhắn: extension chỉ báo kết quả, server tự cập nhật bản ghi.
  let item = null;
  if (task.kind === "dm" && task.dm?.ref) {
    item = outreach.applyDmResult(task.dm.ref, task.result || {});
  }
  if (task.kind === "scan" && task.action === "groups" && task.accountId) mergeScannedGroups(task.accountId, task.result);
  return { ok: true, taskId: task.id, item: item ? { id: item.id, status: item.status } : null };
});

// Nhóm extension lấy được → gộp vào danh sách nhóm đã tham gia của tài khoản.
export function mergeScannedGroups(accountId, result) {
  const account = getDb().accounts?.find((a) => a.id === accountId);
  const got = Array.isArray(result?.groups) ? result.groups : [];
  if (!account || !result?.ok || !got.length) return 0;
  const cache = account.groupsCache || { groups: [], hasMore: false, at: null };
  const byId = new Map((cache.groups || []).map((g) => [String(g.id), g]));
  for (const g of got) {
    const gid = String(g.groupId || g.id || "").trim();
    if (!/^[\w.-]{2,}$/.test(gid)) continue;
    byId.set(gid, { ...byId.get(gid), id: gid, name: String(g.name || byId.get(gid)?.name || gid).slice(0, 200), url: g.url || `https://www.facebook.com/groups/${gid}` });
  }
  account.groupsCache = { ...cache, groups: [...byId.values()], at: nowIso(), source: "extension" };
  saveDb();
  return got.length;
}

// Dashboard giao việc cho extension: chạy trong Chrome bằng phiên Facebook đang đăng nhập.
const FB_URL = /^https:\/\/(www\.|m\.|web\.)?facebook\.com\/.+/;
export function cleanScanRequest(body = {}) {
  const action = String(body.action || "");
  const o = body.options || {};
  const accountId = body.accountId ? String(body.accountId) : null;
  if (accountId && !getAccount(accountId)) throw new Error("tài khoản không tồn tại");
  const n = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== "" && v != null ? Math.round(+v) : d));
  if (action === "feed") {
    const groupId = String(o.groupId || "").trim().replace(/^.*\/groups\/([^/?#]+).*$/, "$1");
    if (!/^[\w.-]{2,}$/.test(groupId)) throw new Error("hãy chọn nhóm hoặc dán link nhóm cần quét");
    const keywords = (Array.isArray(o.keywords) ? o.keywords : String(o.keywords || "").split(/[,\n]/)).map((k) => String(k).trim()).filter(Boolean).slice(0, 30);
    return { action, accountId, options: { groupId, keywords, maxPosts: n(o.maxPosts, 30, 5, 100), scrollRounds: n(o.scrollRounds, 3, 1, 10), requirePhone: !!o.requirePhone } };
  }
  if (action === "comments") {
    const url = String(o.url || "").trim();
    if (!FB_URL.test(url)) throw new Error("hãy dán link bài viết Facebook cần quét bình luận");
    return { action, accountId, options: { url, maxComments: n(o.maxComments, 60, 10, 300), expand: n(o.expand, 2, 0, 6) } };
  }
  if (action === "groups") {
    if (!accountId) throw new Error("hãy chọn tài khoản để lưu danh sách nhóm");
    return { action, accountId, options: { max: n(o.max, 300, 10, 1000) } };
  }
  if (action === "bump") {
    const url = String(o.url || "").trim();
    if (!FB_URL.test(url)) throw new Error("hãy dán link bài viết Facebook cần úp");
    const message = String(o.message || "").trim();
    if (!message) throw new Error("hãy nhập nội dung bình luận úp bài (có thể dùng {a|b} để đổi chữ)");
    return { action, accountId, options: { url, message: message.slice(0, 2000) } };
  }
  throw new Error("việc không hợp lệ");
}

route("POST", /^\/api\/extension\/run$/, async (req) => {
  const clean = cleanScanRequest(await readJson(req));
  const acc = clean.accountId ? getAccount(clean.accountId) : null;
  const task = bridge.enqueueScanTask({ ...clean, accountLabel: acc?.label || "" });
  const conn = bridge.connection();
  return { ok: true, taskId: task.id, connected: conn.connected, note: conn.connected ? "" : "Extension chưa kết nối: mở Chrome có extension, việc sẽ chạy khi extension bật lại (giữ 30 phút)." };
});
route("GET", /^\/api\/extension\/run$/, async () => ({ ok: true, tasks: bridge.listScanTasks(20), connection: bridge.connection() }));
route("GET", /^\/api\/extension\/run\/([\w-]+)$/, async (_req, [taskId]) => {
  const t = bridge.listScanTasks(30).find((x) => x.id === taskId);
  if (!t) throw new Error("không tìm thấy việc");
  return { ok: true, task: t };
});

route("GET", /^\/api\/bridge\/stats$/, async () => bridgeStats());

route("GET", /^\/api\/logs$/, async (req) => {
  const url = new URL(req.url, "http://x");
  return tailLogs(Math.min(500, Number(url.searchParams.get("limit") || 100)));
});

/* --------------------- extension companion endpoints --------------------- */

/**
 * Đồng bộ cookie phiên đăng nhập từ extension.
 *
 * Trước đây tệp này đăng ký route HAI lần và bản CÓ chống trùng bị bản đầu che
 * khuất, nên bấm "Đồng bộ" vài lần là sinh tài khoản trùng. Nay chỉ còn một bản,
 * xử lý đủ mọi chế độ mà extension gửi lên:
 *   - "create"/"create-new": tạo mới.
 *   - có accountId        : cập nhật cookie cho đúng tài khoản đó.
 *   - "upsert"            : đã có tài khoản CÙNG danh tính thì cập nhật, chưa có mới tạo.
 *   - "replace"           : thay cookie của tài khoản cùng nhãn.
 */
route("POST", /^\/api\/extension\/sync$/, async (req) => {
  const body = await readJson(req);
  const { platform, label, cookies, userAgent, mode = "create", accountId } = body || {};
  if (!platform) throw new Error("thiếu platform");
  // Extension gửi object đã tách sẵn; nơi khác có thể gửi chuỗi thô → chuẩn hoá.
  const jar = parseCookies(cookies);
  if (!Object.keys(jar).length) throw new Error("không có cookie nào");

  if (accountId) {
    const updated = updateAccount(accountId, { cookies: jar, label, userAgent, platform });
    log("info", `Extension cập nhật cookie cho ${updated.label}`, { accountId: updated.id });
    return { ok: true, updated: true, account: updated };
  }

  if (mode === "upsert") {
    // Cùng một phiên đăng nhập → cập nhật, không tạo bản ghi thứ hai.
    const idKey = { facebook: "c_user", tiktok: "uid_tt", zalo: "zpw_uid" }[platform];
    const same =
      idKey &&
      jar[idKey] &&
      (getDb().accounts || []).find(
        (a) => a.platform === platform && parseCookies(a.cookies)[idKey] === jar[idKey],
      );
    if (same) {
      const updated = updateAccount(same.id, {
        cookies: jar,
        ...(same.userAgent ? {} : { userAgent }),
        ...(label ? { label } : {}),
      });
      log("info", `Extension cập nhật cookie cho ${updated.label}`, { accountId: updated.id });
      return { ok: true, updated: true, account: updated };
    }
  }

  if (mode === "replace") {
    const existing = listAccounts({ platform }).find((a) => a.label === (label || ""));
    if (existing) {
      const updated = updateAccount(existing.id, { cookies: jar, userAgent });
      return { ok: true, updated: true, account: updated };
    }
  }

  const account = createAccount({ platform, label, cookies: jar, userAgent });
  log("info", `Extension tạo tài khoản ${account.label}`, { accountId: account.id });
  return { ok: true, created: true, account };
});

/**
 * Lưu op manifest do extension recorder ghi lại từ một request thật.
 * Dedupe theo (platform, id) — trước đây bản `unshift` đơn giản che mất bản này
 * nên mỗi lần ghi lại sinh thêm dòng mới và `getPacks` chỉ thấy bản cuối cùng.
 */
route("POST", /^\/api\/custom-ops$/, async (req) => {
  const body = await readJson(req);
  const d = getDb();
  d.customOps ??= [];
  if (!body.platform || !body.method || !body.url) throw new Error("cần platform, method, url");
  const opId = body.id || `${body.method.toLowerCase()}.custom.${Date.now().toString(36)}`;
  const op = {
    id: opId,
    platform: body.platform,
    label: body.label || `Captured ${body.method} ${new URL(body.url).pathname}`,
    category: body.category || "Captured",
    method: body.method,
    url: body.url,
    headers: body.headers || {},
    bodyTemplate: body.bodyTemplate || null,
    params: body.params || [],
    captureNeeded: false,
    custom: true,
    notes: body.notes || "Ghi từ extension recorder",
    createdAt: body.createdAt || nowIso(),
  };
  const idx = d.customOps.findIndex((o) => o.platform === op.platform && o.id === op.id);
  const replaced = idx >= 0;
  if (replaced) d.customOps[idx] = op;
  else d.customOps.push(op);
  d.customOps = d.customOps.slice(-500);
  saveDb();
  log("info", `Lưu custom op ${op.platform}/${op.id}${replaced ? " (thay bản cũ)" : ""}`, { opId });
  return { status: 201, body: { ...op, replaced } };
});

route("DELETE", /^\/api\/custom-ops\/([\w-]+)\/([\w.-]+)$/, async (_req, [platform, opId]) => {
  const d = getDb();
  const before = d.customOps.length;
  d.customOps = d.customOps.filter((o) => !(o.platform === platform && o.id === opId));
  saveDb();
  return { deleted: before - d.customOps.length };
});

route("GET", /^\/api\/extension\/info$/, async () => ({
  name: "ChannelCue",
  version: getDb().version,
  endpoint: "http://127.0.0.1:8788",
  platforms: listPlatforms().map((p) => ({ platform: p.platform, label: p.label })),
}));

/* ------------------------------ static files ----------------------------- */

function serveStatic(req, res, pathname) {
  // icon nhỏ để trình duyệt không báo 404 mỗi lần mở dashboard
  if (pathname === "/favicon.ico") {
    const ico = path.join(PUBLIC_DIR, "favicon.ico");
    if (fs.existsSync(ico)) {
      res.writeHead(200, { "content-type": "image/x-icon", "cache-control": "max-age=86400" });
      fs.createReadStream(ico).pipe(res);
      return;
    }
    res.writeHead(204, { "cache-control": "max-age=86400" });
    res.end();
    return;
  }
  // Bản extension đóng gói sẵn để tải ngay từ dashboard.
  if (pathname === "/revidapi-social-extension.zip" || pathname === "/extension.zip") {
    const zip = path.join(ROOT, "dist", "revidapi-social-extension.zip");
    if (!fs.existsSync(zip)) return send(res, 404, "Chưa có gói extension. Xem mục Tải extension Chrome trong README.");
    res.writeHead(200, {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="revidapi-social-extension.zip"',
      "cache-control": "no-cache",
    });
    fs.createReadStream(zip).pipe(res);
    return;
  }
  // `/` là vỏ React (apps/dashboard/index.html, một tệp); giao diện cũ giữ ở `/cu/` cho tab chưa chuyển sang React.
  if (pathname === "/cu") { res.writeHead(302, { location: "/cu/" }); res.end(); return; }
  const shell = path.join(ROOT, "apps", "dashboard", "index.html");
  if ((pathname === "/" || pathname === "/index.html") && fs.existsSync(shell)) {
    res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-cache" });
    fs.createReadStream(shell).pipe(res);
    return;
  }
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "" || rel === "/cu/") rel = "/index.html";
  const ext = path.extname(rel).toLowerCase();
  if (ext === ".ts") return send(res, 404, "not found");
  const dir = ext === ".js" || ext === ".map" ? CLIENT_DIR : PUBLIC_DIR;
  const full = path.join(dir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  if (!full.startsWith(dir + path.sep)) return send(res, 403, "forbidden");
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, "not found");
  res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-cache" });
  fs.createReadStream(full).pipe(res);
}

export function denyForwardedRequest(req, res) {
  const quaHam = !!(req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || req.headers["x-forwarded-for"]);
  if (quaHam && !/^\/(kenh-chat\/|webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(req.url)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Chỉ mở trên máy này."); return true;
  }
  return false;
}

export function handleRequest(req, res) {
  // Đường hầm Cloudflare của Kênh Chat trỏ vào cổng này: từ Internet chỉ cho webhook/bảng công khai của Kênh Chat.
  if (/^\/(kenh-chat|dung-video|webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(req.url)) {
    gop.chuyen(req, res).catch((e) => { if (!res.headersSent) res.writeHead(500); res.end(String(e.message)); });
    return;
  }
  const url = new URL(req.url, "http://127.0.0.1");
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const pathname = url.pathname;
  const shot = pathname.match(/^\/shots\/([\w.-]+\.png)$/);
  if (shot) {
    const full = path.join(ROOT, "data", "shots", shot[1]);
    if (!fs.existsSync(full)) return send(res, 404, "not found");
    res.writeHead(200, { "content-type": "image/png" });
    return fs.createReadStream(full).pipe(res);
  }
  const labf = pathname.match(/^\/lab\/(lv_[\w-]+)\/(.+)$/);
  if (labf) {
    const f = lab.labFile(labf[1], labf[2]);
    if (!f) return send(res, 404, "not found");
    res.writeHead(200, { "content-type": f.type });
    return fs.createReadStream(f.full).pipe(res);
  }
  const media = pathname.match(/^\/media\/([\w.-]+\.(png|jpg|jpeg|webp|mp4))$/);
  if (media) {
    const full = path.join(MEDIA_DIR, media[1]);
    if (!fs.existsSync(full)) return send(res, 404, "not found");
    res.writeHead(200, { "content-type": media[2] === "mp4" ? "video/mp4" : `image/${media[2] === "jpg" ? "jpeg" : media[2]}` });
    return fs.createReadStream(full).pipe(res);
  }
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = pathname.match(r.pattern);
    if (!m) continue;
    Promise.resolve()
      .then(() => r.handler(req, m.slice(1), url))
      .then(async (result) => {
        if (req.method !== "GET") await flushDb();
        if (result && typeof result === "object" && "status" in result && "body" in result) {
          send(res, result.status, result.body, result.headers || {});
        } else {
          send(res, 200, result ?? { ok: true });
        }
      })
      .catch((err) => {
        log("error", `${req.method} ${pathname}: ${err.message}`);
        send(res, err.status || 400, { error: err.message });
      });
    return;
  }

  if (pathname.startsWith("/api/")) return send(res, 404, { error: `no route: ${req.method} ${pathname}` });
  return serveStatic(req, res, pathname);
}
