/**
 * Ghi request: mở cửa sổ trình duyệt của tài khoản, người dùng thao tác tay, app bắt fetch/XHR
 * rồi biến request được chọn thành "op" chạy lại được.
 */
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { getAccount } from "../accounts/accounts.js";
import { openSession, type BrowserAccount } from "./browser-session.js";
import { onPlatform } from "./browser-tasks.js";

export type Captured = { method: string; url: string; requestHeaders: Record<string, string>; requestBody: string | null; status: number; at: string };

const LIMIT = 200;
const AUTO_STOP_MS = 15 * 60_000;
const HOMES: Record<string, string> = { facebook: "https://www.facebook.com/", tiktok: "https://www.tiktok.com/", zalo: "https://chat.zalo.me/" };

let current: { accountId: string; platform: string; records: Captured[]; close: (() => Promise<void>) | null } | null = null;
let starting = false;

export async function startRecording(accountId: string) {
  if (current?.close || starting) throw new Error("đang ghi rồi, bấm Dừng trước");
  const account = getAccount(accountId) as BrowserAccount | null;
  if (!account || !HOMES[account.platform]) throw new Error("chọn tài khoản Facebook, TikTok hoặc Zalo để ghi");
  starting = true;
  try {
    const s = await openSession(account, { headless: false });
    const records: Captured[] = [];
    const rec = { accountId, platform: account.platform, records, close: null as (() => Promise<void>) | null };
    const timer = setTimeout(() => void stopRecording(), AUTO_STOP_MS);
    timer.unref?.();
    rec.close = async () => { clearTimeout(timer); await s.close(); };
    s.context.on("requestfinished", async (req) => {
      if (!["xhr", "fetch"].includes(req.resourceType()) || !onPlatform(req.url(), account.platform)) return;
      const res = await req.response().catch(() => null);
      records.push({ method: req.method(), url: req.url(), requestHeaders: req.headers(), requestBody: req.postData(), status: res?.status() || 0, at: nowIso() });
      if (records.length > LIMIT) records.shift();
    });
    // Người dùng tự đóng cửa sổ: trả khoá hồ sơ, vẫn giữ danh sách đã ghi.
    s.context.on("close", () => void stopRecording());
    current = rec;
    await s.page.goto(HOMES[account.platform], { waitUntil: "domcontentloaded" }).catch(() => {});
    return recordingState();
  } finally {
    starting = false;
  }
}

export async function stopRecording() {
  const close = current?.close;
  if (current) current.close = null;
  await close?.().catch(() => {});
  return recordingState();
}

/** Không trả header/body ra giao diện: trong đó có token phiên. */
export function recordingState() {
  return {
    ok: true,
    recording: !!current?.close,
    accountId: current?.accountId || null,
    records: (current?.records || []).map((r, index) => ({ index, method: r.method, path: new URL(r.url).pathname, status: r.status, at: r.at })),
  };
}

/** Request đã bắt → op có tham số {{...}}. */
export function buildOp(record: Captured, platform: string) {
  const url = new URL(record.url);
  const params: Record<string, unknown>[] = [];
  const has = (name: string) => params.some((p) => p.name === name);
  const safe = (k: string) => k.replace(/[^\w]/g, "_");
  const search: string[] = [];
  for (const [k, v] of url.searchParams) {
    const name = safe(k);
    params.push({ name, label: k, type: v.length > 60 ? "textarea" : "string", required: false, default: v });
    search.push(`${encodeURIComponent(k)}=%7B%7B${name}%7Curl%7D%7D`);
  }
  const urlTemplate = `${url.origin}${url.pathname}${search.length ? `?${search.join("&")}` : ""}`;

  let bodyTemplate: string | null = null;
  let contentType = "application/x-www-form-urlencoded";
  const raw = record.requestBody || "";
  if (raw.trim().startsWith("{")) {
    contentType = "application/json";
    let parsed: Record<string, unknown> | null = null;
    try { parsed = JSON.parse(raw); } catch { /* giữ nguyên */ }
    if (parsed && typeof parsed === "object") {
      let template = JSON.stringify(parsed);
      for (const [key, val] of Object.entries(parsed)) {
        const name = safe(key);
        const isObject = typeof val === "object";
        if (!has(name)) params.push({ name, label: key, type: isObject ? "json" : "string", required: false, default: isObject ? JSON.stringify(val) : String(val) });
        const slot = isObject ? `{{${name}|json}}` : typeof val === "string" ? `"{{${name}}}"` : `{{${name}}}`;
        template = template.replace(`${JSON.stringify(key)}:${JSON.stringify(val)}`, () => `${JSON.stringify(key)}:${slot}`);
      }
      if (!template.includes("{{")) {
        params.push({ name: "body", label: "Body (JSON)", type: "textarea", required: true, default: raw });
        template = "{{body}}";
      }
      bodyTemplate = template;
    } else bodyTemplate = raw;
  } else if (raw) {
    const parts: string[] = [];
    for (const [k, v] of new URLSearchParams(raw)) {
      const name = safe(k);
      if (!has(name)) params.push({ name, label: k, type: v.length > 80 ? "textarea" : "string", required: k === "variables" || k === "doc_id", default: v });
      parts.push(`${encodeURIComponent(k)}=%7B%7B${name}%7Curl%7D%7D`);
    }
    bodyTemplate = parts.length ? parts.join("&") : raw;
  }

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(record.requestHeaders || {})) {
    const lower = k.toLowerCase();
    if (lower.startsWith(":") || ["cookie", "content-length", "host", "origin", "referer"].includes(lower)) continue;
    headers[lower] = v;
  }
  headers["content-type"] ||= contentType;

  return {
    platform,
    label: `Ghi ${record.method} ${url.pathname.startsWith("/api/graphql") ? "GraphQL" : url.pathname}`,
    category: "Captured",
    method: record.method,
    url: urlTemplate,
    headers,
    bodyTemplate,
    params,
    notes: `Ghi trong app lúc ${record.at}. Trạng thái gốc: ${record.status}. Kiểm tra lại params trước khi chạy.`,
  };
}

/** Lưu op tự tạo, chống trùng theo (platform, id). */
export function saveCustomOp(body: Record<string, any>) {
  const d = getDb();
  d.customOps ??= [];
  if (!body.platform || !body.method || !body.url) throw new Error("cần platform, method, url");
  const opId = body.id || `${String(body.method).toLowerCase()}.custom.${Date.now().toString(36)}`;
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
    notes: body.notes || "Ghi trong app",
    createdAt: body.createdAt || nowIso(),
  };
  const idx = d.customOps.findIndex((o) => o.platform === op.platform && o.id === op.id);
  const replaced = idx >= 0;
  if (replaced) d.customOps[idx] = op;
  else d.customOps.push(op);
  d.customOps = d.customOps.slice(-500);
  saveDb();
  log("info", `Lưu custom op ${op.platform}/${op.id}${replaced ? " (thay bản cũ)" : ""}`, { opId });
  return { ...op, replaced };
}

export function saveRecords(indexes: unknown) {
  if (!current) throw new Error("chưa ghi lần nào");
  const picked = (Array.isArray(indexes) ? indexes : []).map((i) => current!.records[Number(i)]).filter(Boolean);
  if (!picked.length) throw new Error("chưa chọn request nào");
  const stamp = Date.now().toString(36);
  const ops = picked.map((r, i) => saveCustomOp({ ...buildOp(r, current!.platform), id: `${r.method.toLowerCase()}.custom.${stamp}${i}` }));
  return { ok: true, saved: ops.length, ids: ops.map((o) => o.id) };
}
