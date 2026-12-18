import { route, readJson } from "../router.js";
import { getDb, saveDb, log } from "../../../../infrastructure/store.js";
import { listPlatforms, getPacks } from "../../platforms/ops.js";
import * as tasks from "../../queue/tasks.js";
import { listAccounts, createAccount, updateAccount, getAccount } from "../../accounts/accounts.js";
import { bridgeStats } from "../../queue/runner.js";
import { takeNextTask, completeTask } from "../../platforms/bridge.js";
import * as bridge from "../../platforms/bridge.js";
import { id, nowIso, parseCookies } from "../../../../infrastructure/util.js";
import * as leads from "../../social/leads.js";
import * as outreach from "../../social/outreach.js";

// Routes /api: extension. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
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
  let item: {id: string; status: string} | null = null;
  if (task.kind === "dm" && task.dm?.ref) {
    item = outreach.applyDmResult(task.dm.ref, task.result || {});
  }
  if (task.kind === "scan" && task.action === "groups" && task.accountId) mergeScannedGroups(task.accountId, task.result);
  return { ok: true, taskId: task.id, item: item ? { id: item.id, status: item.status } : null };
});

// Nhóm extension lấy được → gộp vào danh sách nhóm đã tham gia của tài khoản.
export function mergeScannedGroups(accountId: string, result: Record<string, any>) {
  const account = getDb().accounts?.find((a) => a.id === accountId);
  const got = Array.isArray(result?.groups) ? result.groups : [];
  if (!account || !result?.ok || !got.length) return 0;
  const cache = account.groupsCache || { groups: [], hasMore: false, at: null };
  const byId = new Map<string, Record<string, any>>((cache.groups || []).map((g: { id: string }) => [String(g.id), g]));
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

export function cleanScanRequest(body: {action?: string; options?: Record<string, unknown>; accountId?: string} = {}) {
  const action = String(body.action || "");
  const o = body.options || {};
  const accountId = body.accountId ? String(body.accountId) : null;
  if (accountId && !getAccount(accountId)) throw new Error("tài khoản không tồn tại");
  const n = (v: unknown, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== "" && v != null ? Math.round(Number(v)) : d));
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
    return { action, accountId, options: { max: n(o.max, 1000, 10, 2000) } };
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
  const t = bridge.listScanTasks(30).find((x: { id: string }) => x.id === taskId);
  if (!t) throw new Error("không tìm thấy việc");
  return { ok: true, task: t };
});

route("GET", /^\/api\/bridge\/stats$/, async () => bridgeStats());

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
    const cookieKeys: Record<string, string> = { facebook: "c_user", tiktok: "uid_tt", zalo: "zpw_uid" };
    const idKey = cookieKeys[platform];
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
