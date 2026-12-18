import { asError } from "../../../infrastructure/errors.js";
type GroupDestination = {id: string; name?: string; url?: string};

type GroupJob = {
  id: string; kind: "search" | "scan"; accountId: string; q: string; status: string; at: string;
  items: Record<string, unknown>[]; groups?: string[]; progress?: number; error?: string; errors?: string[];
};

type RotationEntry = {
  at: string; variant: number; text: string; ai?: string; note?: string; status?: string;
  url?: string; error?: string; postUrl?: string; shot?: string; engaged?: object;
};

import fs from "node:fs";
import path from "node:path";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list, foldVi as norm, fieldPicker } from "../../../infrastructure/util.js";
import * as tasks from "../queue/tasks.js";
import { readAiSettings } from "../ai/webchat/settings.js";
import { driverFor } from "../ai/webchat/index.js";
import { rewriteMany } from "../ai/webchat/rewrite.js";
import { aiAccounts, aiCapacity, openBalanced } from "../ai/webchat/pool.js";
import { groupsToRewrite, postText } from "./rotation-text.js";
import { createPost, engagePost, readPostComments, readGroupFeed, readTimelinePosts, findMyGroupPosts, checkGroupApproval, replyToComment, bumpPost, searchGroups, joinGroup, spin, sleep } from "./browser.js";
import { enqueueTask } from "./publisher.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";
import { askWebChatMessages, resolveTextPurpose, webTextStatus } from "../ai/webchat/run.js";
import { agentSettings } from "../ai/agent.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";

/**
 * Marketing tools for Facebook groups. Everything that touches the browser goes
 * through the shared publisher queue (one browser action at a time).
 *  - rotations: post one message (≤4 variants + spintax) to many groups, one
 *    group per step with a random gap, skipping groups that hold posts for approval
 *  - radars: watch posts, let AI pick real buyers among new comments → leads
 *  - bumps: comment on your own post at set times (delete the previous bump)
 *  - group search + keyword scan of group feeds
 */

const headless = () => getDb().settings.browserHeadless !== false;
const running = new Set();
let timer = null;

function db() {
  const d = getDb();
  d.rotations ||= [];
  d.radars ||= [];
  d.leads ||= [];
  d.bumps ||= [];
  d.groupScans ||= [];
  return d;
}
const account = (aid: string) => getDb().accounts.find((a) => a.id === aid);
const num = (v: unknown, def: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def; };
const pushHist = (o: Record<string, any>, entry: Record<string, any>, max = 200) => { o.history = [{ at: nowIso(), ...entry }, ...(o.history || [])].slice(0, max); };

function queueOnce(key: string, fn: () => Promise<unknown>, accountId?: string) {
  if (running.has(key)) return { queued: true, already: true };
  running.add(key);
  enqueueTask(() => fn().catch((err) => log("error", `[marketing] ${key}: ${err.message}`)).finally(() => running.delete(key)), accountId);
  return { queued: true };
}

function toMedia(url: string) {
  const file = path.join(MEDIA_DIR, path.basename(String(url)));
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = ext === "mp4" ? "video/mp4" : `image/${ext === "jpg" ? "jpeg" : ext || "png"}`;
  return { name: path.basename(file), type, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString("base64")}` };
}

/* ───────────────────────── group approval memory ───────────────────────── */

export function groupApproval(acc: Record<string, any>, gid: string) {
  return acc?.groupMeta?.[gid]?.approval || "unknown";
}
function setApproval(acc: Record<string, any>, gid: string, approval: string, why: string) {
  acc.groupMeta ||= {};
  acc.groupMeta[gid] = { ...(acc.groupMeta[gid] || {}), approval, why, at: nowIso() };
  saveDb();
}

/** Check several groups for "posts need approval" (queued, read-only). */
export function checkApprovals(accountId: string, groupIds: string[]) {
  const acc = account(accountId);
  if (!acc) throw new Error("không tìm thấy tài khoản");
  const ids = list(groupIds).slice(0, 40);
  return queueOnce(`approval:${accountId}`, async () => {
    for (const gid of ids) {
      if (groupApproval(acc, gid) === "required") continue;
      try {
        const r = await checkGroupApproval(acc, gid, { headless: headless() });
        if (r.approval === "required" || groupApproval(acc, gid) === "unknown") setApproval(acc, gid, r.approval, r.why);
      } catch (caught) {
        const err = asError(caught);
        if (err.fatal) return;
      }
      await sleep(2000 + Math.random() * 3000);
    }
  });
}

/* ───────────────────────────── 1. rotations ───────────────────────────── */

function cleanRotation(input: Record<string, any>, prev: {variants?: string[]} = {}) {
  const pick = fieldPicker(input, prev);
  const groups = (pick("groups", []) || []).map((g: { id: string; name: string }) => ({ id: String(g.id || "").trim(), name: String(g.name || g.id || "").trim() })).filter((g: { id: string }) => g.id);
  const r = {
    name: String(pick("name", "") || "").trim() || `Đăng nhóm ${new Date().toLocaleDateString("vi-VN")}`,
    accountId: String(pick("accountId", "")),
    groups: [...new Map(groups.map((g: { id: string }) => [g.id, g])).values()],
    variants: (Array.isArray(input.variants) ? input.variants : prev.variants || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 4),
    images: list(pick("images", [])).slice(0, 10),
    link: String(pick("link", "") || "").trim(),
    format: ["status", "background", "link", "photo", "video"].includes(pick("format", "")) ? pick("format", "") : "",
    background: Math.min(8, Math.max(1, parseInt(pick("background", 1), 10) || 1)),
    aiRewrite: !!pick("aiRewrite", false),
    skipApproval: pick("skipApproval", true) !== false,
    autoLike: !!pick("autoLike", false),
    firstComment: String(pick("firstComment", "") || "").trim(),
    gapMin: num(pick("gapMin", 60), 60, 30, 3600),
    gapMax: num(pick("gapMax", 120), 120, 30, 7200),
    startAt: pick("startAt", "") || "",
    dryRun: !!pick("dryRun", false),
  };
  if (r.gapMax < r.gapMin) r.gapMax = r.gapMin;
  if (!account(r.accountId)) throw new Error("chưa chọn tài khoản");
  if (!r.groups.length) throw new Error("chưa chọn nhóm nào");
  if (!r.variants.length) throw new Error("chưa có nội dung bài");
  // Bản cũ chưa có loại bài: suy từ ảnh/link như trước.
  if (!r.format) r.format = r.images.length ? (r.images.some((u) => /\.mp4$/i.test(u)) ? "video" : "photo") : r.link ? "link" : "status";
  if (r.format === "background") {
    const long = r.variants.findIndex((v) => v.length > 130);
    if (long >= 0) throw new Error(`chữ nền màu tối đa 130 ký tự — bản ${long + 1} đang ${r.variants[long].length} ký tự`);
  }
  if (r.format === "link" && !/^https?:\/\//i.test(r.link)) throw new Error("loại bài Chữ + link cần một link bắt đầu bằng http");
  if (r.format === "photo") r.images = r.images.filter((u) => !/\.mp4$/i.test(u));
  if (r.format === "video") r.images = r.images.filter((u) => /\.mp4$/i.test(u)).slice(0, 1);
  if ((r.format === "photo" || r.format === "video") && !r.images.length) throw new Error(r.format === "video" ? "chưa tải video lên" : "chưa chọn ảnh nào");
  return r;
}

function rotationView(r: Record<string, any>) {
  const res = Object.values<{status: string}>(r.results || {});
  const count = (s: string) => res.filter((x) => x.status === s).length;
  const left = r.groups.filter((g: { id: string }) => !r.results?.[g.id]).length;
  const avg = (r.gapMin + r.gapMax) / 2;
  const eta = r.status === "running" && left ? new Date(Math.max(Date.now(), Date.parse(r.nextAt || 0) || Date.now()) + (left - 1) * avg * 1000 + left * 45_000).toISOString() : null;
  const rw = Object.entries<{status: string}>(r.rewrites || {}).filter(([gid]) => r.groups.some((g: { id: string }) => g.id === gid)).map(([, x]) => x.status);
  return { ...r, stats: { total: r.groups.length, ok: count("ok"), pending: count("pending"), skipped: count("skipped"), failed: count("failed"), dry: count("dry"), left, rewritten: rw.filter((s) => s === "ok").length, rewriteFailed: rw.filter((s) => s === "failed").length }, eta, running: running.has(`rot:${r.id}`) };
}

export const listRotations = () => db().rotations.map(rotationView);

export function saveRotation(input: Record<string, any>) {
  const d = db();
  const prev = input.id ? d.rotations.find((x: { id: string }) => x.id === input.id) : null;
  if (prev && prev.status === "running") throw new Error("đang chạy — tạm dừng trước khi sửa");
  if (prev && prev.status === "rewriting") throw new Error("đang viết lại bằng AI — tạm dừng trước khi sửa");
  const r = cleanRotation(input, prev || {});
  if (prev && (JSON.stringify(prev.variants) !== JSON.stringify(r.variants) || prev.format !== r.format || prev.link !== r.link)) prev.rewrites = {}; // đổi nội dung ⇒ bản AI cũ không còn đúng
  if (prev) Object.assign(prev, r);
  else d.rotations.unshift({ id: id("rot"), createdAt: nowIso(), status: "draft", results: {}, history: [], ...r });
  saveDb();
  return rotationView(prev || d.rotations[0]);
}

export function deleteRotation(rid: string) {
  const d = db();
  d.rotations = d.rotations.filter((x: { id: string }) => x.id !== rid);
  saveDb();
  return { ok: true };
}

/* ───────── viết lại bằng web chat AI (chạy ngoài hàng đợi publisher để không chặn các việc đăng khác) ───────── */

const rewriting = new Set();
const startTime = (r: Record<string, any>) => { const t = Date.parse(r.startAt || ""); return new Date(Number.isFinite(t) && t > Date.now() ? t : Date.now()).toISOString(); };

/** Thiết lập AI đã đủ để chạy: có nhà cung cấp và ít nhất một tài khoản AI cùng loại. Ném lỗi tiếng Việt nếu thiếu. */
function aiReady() {
  const ai = readAiSettings(getDb().settings);
  if (!ai.provider) throw new Error("chưa chọn nhà cung cấp AI ở Cài đặt");
  if (!aiAccounts(ai.provider).length) throw new Error("chưa có tài khoản AI nào thuộc nhà cung cấp đã chọn (thêm ở Thêm kênh)");
  return { ai: { ...ai, provider: ai.provider } };
}

function startRewrite(r: Record<string, any>, mode: "failed" | "missing") {
  const key = `rw:${r.id}`;
  if (rewriting.has(key)) return;
  rewriting.add(key);
  rewriteRotation(r, mode)
    .then(() => true, (err) => { log("error", `[marketing] ${key}: ${err.message}`); pushHist(r, { status: "failed", error: `viết lại AI lỗi: ${err.message}` }); return false; })
    .then((clean) => {
      rewriting.delete(key);
      // Người dùng tạm dừng rồi chạy tiếp lúc lượt cũ còn đang đóng trình duyệt: startRewrite đã bị bỏ qua, phải viết tiếp phần còn thiếu thay vì đăng bản gốc.
      const unposted = r.groups.filter((g: { id: string }) => !r.results?.[g.id]);
      if (clean && r.status === "rewriting" && db().rotations.includes(r) && groupsToRewrite(unposted, r.rewrites, "missing").length) return startRewrite(r, "missing");
      finishRewrite(r);
    })
    .catch((err) => log("error", `[marketing] ${key}: ${err.message}`));
}

async function rewriteRotation(r: Record<string, any>, mode: "failed" | "missing") {
  const { ai } = aiReady();
  const pending = r.groups.filter((g: { id: string }) => !r.results?.[g.id]);
  const variantOf = new Map();
  const jobs = groupsToRewrite(pending, r.rewrites, mode).map((gid) => {
    const v = r.groups.findIndex((g: { id: string }) => g.id === gid) % r.variants.length;
    variantOf.set(gid, v + 1);
    return { key: gid, text: spin(r.variants[v]) };
  });
  r.rewrites ||= {};
  const target = r.rewrites;
  await rewriteMany(jobs, {
    driver: driverFor(ai.provider),
    open: async () => openBalanced(ai.provider),
    tabs: aiCapacity(ai.provider),
    shouldStop: () => r.status !== "rewriting" || !db().rotations.includes(r),
    onResult: (o) => {
      if (r.rewrites !== target) return; // reset hoặc sửa nội dung giữa chừng: kết quả muộn không còn giá trị
      const base = { provider: ai.provider, at: nowIso(), variant: variantOf.get(o.key) };
      r.rewrites[o.key] = o.ok ? { ...base, text: o.text, status: "ok" } : { ...base, text: "", status: "failed", error: o.error };
      saveDb();
    },
  });
}

function finishRewrite(r: Record<string, any>) {
  if (r.status !== "rewriting") { saveDb(); return; } // người dùng đã tạm dừng/xoá
  const back = r.afterRewrite || "running";
  r.status = back;
  if (back === "running") r.nextAt = startTime(r);
  const ids = new Set(r.groups.map((g: { id: string }) => g.id));
  const all = Object.entries<{status: string}>(r.rewrites || {}).filter(([gid]) => ids.has(gid)).map(([, x]) => x.status);
  pushHist(r, { status: "info", note: `đã viết lại ${all.filter((s) => s === "ok").length}/${r.groups.length} bản, ${all.filter((s) => s === "failed").length} lỗi sẽ đăng bản gốc` });
  saveDb();
  if (back === "running") tick();
}

export function controlRotation(rid: string, action: string) {
  const r = db().rotations.find((x: { id: string }) => x.id === rid);
  if (!r) throw new Error("không tìm thấy lượt đăng");
  if (r.status === "rewriting" && action !== "pause") throw new Error("đang viết lại bằng AI — tạm dừng trước");
  if (action === "start") {
    const pending = r.groups.filter((g: { id: string }) => !r.results?.[g.id]);
    if (!pending.length) throw new Error("đã đăng hết các nhóm — bấm Đăng lại để chạy từ đầu");
    if (r.aiRewrite && groupsToRewrite(pending, r.rewrites, "missing").length) {
      aiReady(); // lỗi cấu hình báo ngay, lượt đăng giữ nguyên trạng thái
      r.status = "rewriting";
      r.afterRewrite = "running";
    } else {
      r.status = "running";
      r.nextAt = startTime(r);
    }
  } else if (action === "rewrite") {
    if (!r.aiRewrite) throw new Error("lượt đăng này không bật viết lại bằng AI");
    if (!groupsToRewrite(r.groups.filter((g: { id: string }) => !r.results?.[g.id]), r.rewrites, "failed").length) throw new Error("không có bản viết lại nào bị lỗi");
    aiReady();
    r.afterRewrite = r.status;
    r.status = "rewriting";
  } else if (action === "pause") r.status = "paused";
  else if (action === "reset") { r.status = "draft"; r.results = {}; r.rewrites = {}; r.nextAt = null; }
  else if (action === "retry") {
    for (const [gid, x] of Object.entries<{status: string}>(r.results || {})) if (x.status === "failed") delete r.results[gid];
    r.status = "running"; r.nextAt = nowIso();
  } else throw new Error("thao tác không hợp lệ");
  pushHist(r, { status: "info", note: { start: "bắt đầu chạy", pause: "tạm dừng", reset: "đặt lại từ đầu", retry: "chạy lại các nhóm lỗi", rewrite: "viết lại các bản AI lỗi" }[action] });
  saveDb();
  if (r.status === "rewriting") startRewrite(r, action === "rewrite" ? "failed" : "missing");
  else if (r.status === "running") tick();
  return rotationView(r);
}

async function rotationStep(r: Record<string, any>) {
  const acc = account(r.accountId);
  if (!acc) { r.status = "paused"; pushHist(r, { status: "failed", error: "tài khoản đã bị xoá" }); saveDb(); return; }
  if (acc.blockedUntil && Date.parse(acc.blockedUntil) > Date.now()) {
    r.nextAt = acc.blockedUntil;
    pushHist(r, { status: "wait", note: `tài khoản tạm nghỉ tới ${new Date(acc.blockedUntil).toLocaleString("vi-VN")}` });
    saveDb();
    return;
  }
  // Skip known approval groups without spending a browser run on them.
  let g;
  for (;;) {
    g = r.groups.find((x: { id: string }) => !r.results?.[x.id]);
    if (!g) break;
    if (r.skipApproval && groupApproval(acc, g.id) === "required") {
      r.results[g.id] = { status: "skipped", at: nowIso(), note: "nhóm cần duyệt bài" };
      pushHist(r, { status: "skipped", group: g.name, note: "nhóm cần duyệt bài — bỏ qua" });
      continue;
    }
    break;
  }
  if (!g) { r.status = "done"; r.nextAt = null; pushHist(r, { status: "info", note: "đã chạy hết các nhóm" }); saveDb(); return; }

  const done = Object.keys(r.results || {}).length;
  const vIndex = done % r.variants.length;
  const fmt = r.format || (r.images.length ? "photo" : r.link ? "link" : "status");
  const spun = spin(r.variants[vIndex]);
  const rw = r.aiRewrite ? r.rewrites?.[g.id] : undefined;
  const text = r.aiRewrite ? postText(rw, spun, fmt) : spun;
  const usedRewrite = text !== spun && rw?.status === "ok";
  const media = fmt === "photo" || fmt === "video" ? r.images.map(toMedia).filter(Boolean) : [];
  if ((fmt === "photo" || fmt === "video") && !media.length) throw new Error("tệp ảnh/video của bài đã bị xoá khỏi máy — sửa lượt đăng và tải lại");
  const entry: RotationEntry = { at: nowIso(), variant: usedRewrite && rw.variant ? rw.variant : vIndex + 1, text: text.slice(0, 300) };
  if (usedRewrite) entry.ai = rw.provider;
  else if (r.aiRewrite) entry.note = "AI lỗi, đăng bản gốc";
  try {
    const res = await createPost(acc, { type: "group", targetId: g.id }, { text, media, link: fmt === "link" ? r.link : "", background: fmt === "background" ? r.background || 1 : 0, dryRun: r.dryRun, headless: headless() });
    if (r.dryRun) { Object.assign(entry, { status: "dry", shot: res.shot }); }
    else if (res.pending) {
      Object.assign(entry, { status: "pending", url: res.url });
      setApproval(acc, g.id, "required", "bài vừa đăng bị giữ chờ duyệt");
    } else {
      Object.assign(entry, { status: "ok", url: res.url });
      if (groupApproval(acc, g.id) !== "required") setApproval(acc, g.id, "instant", "bài đăng lên ngay");
    }
  } catch (caught) {
    const err = asError(caught);
    Object.assign(entry, { status: "failed", error: err.message, shot: err.shot });
    if (noteFailure(acc.id, err)) {
      r.status = "paused";
      r.results[g.id] = entry;
      pushHist(r, { status: "failed", group: g.name, error: `${err.message} — Facebook chặn, đã dừng và cho tài khoản nghỉ 24 giờ` });
      saveDb();
      return;
    }
  }
  r.results[g.id] = entry;
  pushHist(r, { status: entry.status, group: g.name, variant: entry.variant, url: entry.url, error: entry.error, shot: entry.shot, note: entry.note });
  saveDb();

  // Like + first comment on the real post (only when it went live).
  if (entry.status === "ok" && (r.autoLike || r.firstComment)) {
    try {
      await sleep(8000 + Math.random() * 7000);
      const mine = await findMyGroupPosts(acc, g.id, { headless: headless(), limit: 3 });
      const postUrl = mine.posts[0]?.url;
      if (!postUrl) throw new Error("chưa tìm thấy link bài vừa đăng");
      entry.postUrl = postUrl;
      const comment = r.firstComment ? spin(r.firstComment) : "";
      if (comment) checkAccount(acc.id);
      const e = await engagePost(acc, postUrl, { reaction: r.autoLike ? "like" : "", comment, headless: headless() });
      if (comment) recordAction(acc.id, postUrl, { comment: true });
      entry.engaged = { liked: !!e.reacted || !!e.already, commented: !!e.commented };
      pushHist(r, { status: "ok", group: g.name, url: postUrl, note: [r.autoLike && "đã thích", comment && "đã bình luận đầu"].filter(Boolean).join(", ") });
    } catch (caught) {
      const err = asError(caught);
      noteFailure(acc.id, err);
      pushHist(r, { status: "warn", group: g.name, note: `đăng được nhưng thích/bình luận lỗi: ${err.message}` });
    }
    saveDb();
  }

  const left = r.groups.some((x: { id: string }) => !r.results?.[x.id]);
  if (!left) { r.status = "done"; r.nextAt = null; pushHist(r, { status: "info", note: "đã chạy hết các nhóm" }); }
  else r.nextAt = new Date(Date.now() + (r.gapMin + Math.random() * (r.gapMax - r.gapMin)) * 1000).toISOString();
  saveDb();
}

/* ───────────────────────────── 2. comment radar ───────────────────────────── */

const RADAR_PROMPT = `Bạn lọc bình luận Facebook để tìm KHÁCH MUA THẬT cho người bán.
Sản phẩm/dịch vụ của người bán: {product}

Với mỗi bình luận, chấm điểm 0-100 khả năng là người muốn mua (hỏi giá, hỏi ship, xin tư vấn, để lại SĐT, "ib", "check inbox"...).
Điểm THẤP cho: người bán khác chào hàng/quảng cáo chéo, spam link, tag bạn bè vô nghĩa, khen chê chung chung, chủ bài tự trả lời.
Viết sẵn câu trả lời ngắn (1-2 câu, thân thiện, tự nhiên, tiếng Việt, không hứa điều không biết) cho người có điểm >= 50.

Trả về DUY NHẤT JSON: {"items":[{"i":<số thứ tự>,"score":<0-100>,"reason":"<lý do ngắn>","reply":"<câu trả lời hoặc rỗng>"}]}`;

const PHONE_RE = /(?:\+?84|0)(?:[\s.-]?\d){8,10}/g;
const findPhone = (t: string) => (String(t).match(PHONE_RE) || []).map((x) => x.replace(/[\s.-]/g, "")).find((x) => x.replace(/^\+?84/, "0").length >= 10 && x.replace(/^\+?84/, "0").length <= 11) || "";

function cleanRadar(input: Record<string, any>, prev = {}) {
  const pick = fieldPicker(input, prev);
  const posts = (Array.isArray(pick("posts", [])) ? pick("posts", []) : list(pick("posts", "")).map((url) => ({ url })))
    .map((p: Record<string, any>) => (typeof p === "string" ? { url: p } : p))
    .map((p: { url: string; title: string }) => ({ url: String(p.url || "").trim(), title: String(p.title || "").trim() }))
    .filter((p: { url: string }) => /^https?:\/\/(www\.|m\.)?facebook\.com\//.test(p.url));
  const r = {
    name: String(pick("name", "") || "").trim() || "Radar bình luận",
    accountId: String(pick("accountId", "")),
    posts: [...new Map(posts.map((p: { url: string }) => [p.url, p])).values()].slice(0, 30),
    // Trang cá nhân / fanpage: mỗi lượt quét tự lấy N bài mới nhất rồi đọc bình luận.
    sources: [...new Set(list(Array.isArray(pick("sources", [])) ? pick("sources", []).join("\n") : pick("sources", ""))
      .map((u) => String(u).trim()).filter((u) => /^https?:\/\/(www\.|m\.)?facebook\.com\/.+/.test(u) && !/\/(posts|permalink|videos|reel)\b|story_fbid=/.test(u)))].slice(0, 5),
    latestN: num(pick("latestN", 5), 5, 1, 20),
    actAs: String(pick("actAs", "") || ""),
    product: String(pick("product", "") || "").trim(),
    intervalMin: num(pick("intervalMin", 15), 15, 10, 1440),
    minScore: num(pick("minScore", 60), 60, 0, 100),
    model: String(pick("model", "") || ""),
    active: !!pick("active", false),
  };
  if (!account(r.accountId)) throw new Error("chưa chọn tài khoản");
  if (!r.posts.length && !r.sources.length) throw new Error("hãy dán link bài viết, hoặc link trang cá nhân/fanpage để tự theo dõi bài mới");
  if (!r.product) {
    // Bỏ trống thì lấy từ hồ sơ doanh nghiệp đã khai ở Bộ não, đỡ phải gõ lại.
    const b = getDb().brain?.business || {};
    r.product = [b.name, b.industry].filter(Boolean).join(" — ");
  }
  if (!r.product) throw new Error("hãy mô tả ngắn sản phẩm (hoặc khai hồ sơ doanh nghiệp) để AI biết ai là khách");
  return r;
}

const radarView = (r: Record<string, any>) => ({ ...r, seen: undefined, seenCount: Object.keys(r.seen || {}).length, leadsNew: db().leads.filter((l: { radarId: string; status: string }) => l.radarId === r.id && l.status === "new").length, running: running.has(`radar:${r.id}`) });
export const listRadars = () => db().radars.map(radarView);

export function saveRadar(input: Record<string, any>) {
  const d = db();
  const prev = input.id ? d.radars.find((x: { id: string }) => x.id === input.id) : null;
  const r = cleanRadar(input, prev || {});
  if (prev) Object.assign(prev, r);
  else d.radars.unshift({ id: id("rad"), createdAt: nowIso(), seen: {}, history: [], ...r });
  saveDb();
  return radarView(prev || d.radars[0]);
}
export function deleteRadar(rid: string) {
  const d = db();
  d.radars = d.radars.filter((x: { id: string }) => x.id !== rid);
  saveDb();
  return { ok: true };
}

function parseJson(text: string) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI không trả JSON");
  return JSON.parse(m[0]);
}

async function runRadar(r: Record<string, any>) {
  const acc = account(r.accountId);
  if (!acc) throw new Error("tài khoản đã bị xoá");
  const ai = webTextStatus("write");
  if (!ai.ready) throw new Error(ai.problem || "chưa cấu hình AI trình duyệt ở Cài đặt để AI lọc khách");
  r.lastRunAt = nowIso();
  r.seen ||= {};
  saveDb();
  let found = 0, read = 0, credits = 0;
  const auto: {url: string; title: string; auto: boolean}[] = [];
  for (const src of r.sources || []) {
    try {
      const got = await readTimelinePosts(acc, src, { limit: r.latestN || 5, headless: headless(), actAs: r.actAs || "" });
      for (const p of got) auto.push({ url: p.url, title: (p.text || "").slice(0, 80), auto: true });
    } catch (caught) {
      const err = asError(caught);
      pushHist(r, { status: "failed", url: src, error: `đọc bài mới của trang lỗi: ${err.message}` });
      if (err.fatal) { saveDb(); return; }
    }
  }
  const watch = [...new Map([...r.posts, ...auto].map((p) => [p.url, p])).values()];
  for (const p of watch) {
    let comments;
    try {
      comments = await readPostComments(acc, p.url, { headless: headless(), limit: 60, actAs: r.actAs || "" });
    } catch (caught) {
      const err = asError(caught);
      pushHist(r, { status: "failed", url: p.url, error: `đọc bình luận lỗi: ${err.message}` });
      if (err.fatal) break;
      continue;
    }
    const fresh = comments.filter((c) => c.text && !c.reply && !r.seen[c.link || `${c.author}|${c.text.slice(0, 80)}`]);
    read += comments.length;
    for (const c of fresh) r.seen[c.link || `${c.author}|${c.text.slice(0, 80)}`] = nowIso();
    if (!fresh.length) continue;
    const batch = fresh.slice(0, 40);
    let items: {i: number; score: number; reason?: string; reply?: string}[] = [];
    try {
      const input = batch.map((c, i) => `${i + 1}. ${c.author || "?"}: ${c.text.slice(0, 400)}`).join("\n");
      const res = await askWebChatMessages([{ role: "system", content: RADAR_PROMPT.replace("{product}", r.product) }, { role: "user", content: input }], { purpose: resolveTextPurpose("write"), timeoutMs: 180_000 });
      items = parseJson(res.text).items || [];
    } catch (caught) {
      const err = asError(caught);
      for (const c of batch) delete r.seen[c.link || `${c.author}|${c.text.slice(0, 80)}`];
      pushHist(r, { status: "failed", url: p.url, error: `AI lỗi: ${err.message}` });
      continue;
    }
    for (const it of items) {
      const c = batch[Number(it.i) - 1];
      if (!c) continue;
      const phone = findPhone(c.text);
      const score = Math.max(Number(it.score) || 0, phone ? 70 : 0);
      if (score < r.minScore) continue;
      db().leads.unshift({ id: id("lead"), radarId: r.id, accountId: r.accountId, actAs: r.actAs || "", postUrl: p.url, postTitle: p.title, commentUrl: c.link || "", author: c.author || "", text: c.text.slice(0, 1000), phone, score, reason: String(it.reason || "").slice(0, 200), reply: String(it.reply || "").trim(), status: "new", at: nowIso() });
      found++;
    }
  }
  db().leads = db().leads.slice(0, 2000);
  const keys = Object.entries<string>(r.seen).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, 5000);
  r.seen = Object.fromEntries(keys);
  pushHist(r, { status: "ok", note: `${auto.length ? `${auto.length} bài mới từ trang · ` : ""}đọc ${read} bình luận, thêm ${found} khách tiềm năng`, credits });
  saveDb();
}

export function runRadarNow(rid: string) {
  const r = db().radars.find((x: { id: string }) => x.id === rid);
  if (!r) throw new Error("không tìm thấy radar");
  return queueOnce(`radar:${rid}`, () => runRadar(r).catch((err) => { pushHist(r, { status: "failed", error: err.message }); saveDb(); }), r.accountId);
}

export function listLeads({ status = "" } = {}) {
  // db.leads dùng chung với leads.js: lead của radar có score/reason, lead của bộ
  // quét group thì không. Chuẩn hoá để giao diện không phải đoán.
  const radars = Object.fromEntries(db().radars.map((r: { id: string; name: string }) => [r.id, r.name]));
  return db()
    .leads.filter((l: { status: string }) => !status || (l.status || "new") === status)
    .slice(0, 500)
    .map((l: { status: string; radarId: string; score: number }) => ({ ...l, status: l.status || "new", radarName: radars[l.radarId] || "", score: Number.isFinite(Number(l.score)) ? Number(l.score) : null }));
}

export function updateLead(lid: string, patch: Record<string, any>) {
  const l = db().leads.find((x: { id: string }) => x.id === lid);
  if (!l) throw new Error("không tìm thấy khách");
  if (patch.status && ["new", "saved", "skipped", "sent"].includes(patch.status)) l.status = patch.status;
  if (patch.reply !== undefined) l.reply = String(patch.reply).slice(0, 1000);
  if (patch.note !== undefined) l.note = String(patch.note).slice(0, 500);
  saveDb();
  return l;
}

export async function rewriteLead(lid: string) {
  const l = db().leads.find((x: { id: string }) => x.id === lid);
  if (!l) throw new Error("không tìm thấy khách");
  const r = db().radars.find((x: { id: string }) => x.id === l.radarId);
  const res = await askWebChatMessages([
    { role: "system", content: `Viết lại câu trả lời bình luận Facebook cho người bán "${r?.product || ""}". 1-2 câu, tự nhiên, khác câu cũ, tiếng Việt. Chỉ trả câu trả lời.` },
    { role: "user", content: `Bình luận của khách: ${l.text}\nCâu cũ: ${l.reply}` },
  ], { purpose: resolveTextPurpose("write"), timeoutMs: 180_000 });
  l.reply = res.text.trim().replace(/^["“]|["”]$/g, "");
  saveDb();
  return { ...l, credits: 0, provider: res.provider };
}

export function sendLeadReply(lid: string, { dryRun = false } = {}) {
  const l = db().leads.find((x: { id: string }) => x.id === lid);
  if (!l) throw new Error("không tìm thấy khách");
  if (!l.commentUrl) throw new Error("bình luận này không có link riêng — mở bài để trả lời tay");
  if (!l.reply.trim()) throw new Error("chưa có câu trả lời");
  const acc = account(l.accountId);
  if (!acc) throw new Error("tài khoản đã bị xoá");
  if (!dryRun) checkAccount(acc.id);
  l.sending = true;
  saveDb();
  return queueOnce(`lead:${lid}`, async () => {
    try {
      const res = await replyToComment(acc, l.commentUrl, l.reply, { dryRun, headless: headless(), actAs: l.actAs || "" });
      if (dryRun) l.lastDry = { at: nowIso(), shot: res.shot };
      else { l.status = "sent"; l.sentAt = nowIso(); recordAction(acc.id, l.commentUrl); }
      delete l.error;
    } catch (caught) {
      const err = asError(caught);
      l.error = err.message;
      noteFailure(acc.id, err);
    } finally {
      delete l.sending;
      saveDb();
    }
  });
}

/* ───────────────────────────── 3. bumps ───────────────────────────── */

const bumpCap = () => num(getDb().settings.bumpDailyCap, 30, 1, 200);
const bumpsToday = () => {
  const day = new Date().toDateString();
  return db().bumps.reduce((n: number, b: Record<string, any>) => n + (b.history || []).filter((h: { status: string; at: string }) => (h.status === "ok") && new Date(h.at).toDateString() === day).length, 0);
};

function cleanBump(input: Record<string, any>, prev = {}) {
  const pick = fieldPicker(input, prev);
  const times = list(pick("times", [])).flatMap((t) => String(t).split(/[,;\s]+/)).filter(Boolean).map((t) => t.trim().replace(/^(\d{1,2})\s*[hH]$/, "$1:00").replace(/^(\d{1,2})\s*[hH.:]\s*(\d{2})$/, "$1:$2")).filter((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)).map((t) => t.padStart(5, "0"));
  const b = {
    label: String(pick("label", "") || "").trim(),
    accountId: String(pick("accountId", "")),
    postUrl: String(pick("postUrl", "") || "").trim(),
    times: [...new Set(times)].sort().slice(0, 12),
    comments: list(pick("comments", [])).slice(0, 20),
    deleteOld: pick("deleteOld", true) !== false,
    active: !!pick("active", false),
    dryRun: !!pick("dryRun", false),
  };
  if (!account(b.accountId)) throw new Error("chưa chọn tài khoản");
  if (!/^https?:\/\/(www\.|m\.)?facebook\.com\//.test(b.postUrl)) throw new Error("link bài viết Facebook không hợp lệ");
  if (!b.times.length) throw new Error("chưa có giờ úp (dạng 08:30)");
  if (!b.comments.length) throw new Error("chưa có mẫu bình luận úp");
  b.label ||= b.postUrl.replace(/^https?:\/\/(www\.)?facebook\.com\//, "").slice(0, 60);
  return b;
}

const bumpView = (b: Record<string, any>) => ({ ...b, running: running.has(`bump:${b.id}`) });
export const listBumps = () => ({ items: db().bumps.map(bumpView), today: bumpsToday(), cap: bumpCap() });

export function saveBump(input: Record<string, any>) {
  const d = db();
  const prev = input.id ? d.bumps.find((x: { id: string }) => x.id === input.id) : null;
  const b = cleanBump(input, prev || {});
  if (prev) Object.assign(prev, b);
  else d.bumps.unshift({ id: id("bump"), createdAt: nowIso(), history: [], lastSlot: "", ...b });
  if (input.bumpDailyCap !== undefined) getDb().settings.bumpDailyCap = num(input.bumpDailyCap, 30, 1, 200);
  saveDb();
  return bumpView(prev || d.bumps[0]);
}
export function deleteBump(bid: string) {
  const d = db();
  d.bumps = d.bumps.filter((x: { id: string }) => x.id !== bid);
  saveDb();
  return { ok: true };
}

async function runBump(b: Record<string, any>, slot = "") {
  const acc = account(b.accountId);
  if (!acc) throw new Error("tài khoản đã bị xoá");
  if (!b.dryRun) {
    if (bumpsToday() >= bumpCap()) { pushHist(b, { status: "skip", note: `đã đủ ${bumpCap()} lượt úp hôm nay` }); saveDb(); return; }
    try { checkAccount(acc.id); } catch (caught) { const err = asError(caught); pushHist(b, { status: "skip", note: err.message }); saveDb(); return; }
  }
  const used = (b.history || []).filter((h: { text: string }) => h.text).slice(0, Math.max(0, b.comments.length - 1)).map((h: { template: string }) => h.template);
  const pool = b.comments.map((c: string, i: number) => ({ c, i })).filter((x: { i: number }) => !used.includes(x.i));
  const pickT = (pool.length ? pool : b.comments.map((c: string, i: number) => ({ c, i })))[Math.floor(Math.random() * (pool.length || b.comments.length))];
  const text = spin(pickT.c);
  try {
    const res = await bumpPost(acc, b.postUrl, { text, deleteText: b.deleteOld ? b.lastComment || "" : "", dryRun: b.dryRun, headless: headless() });
    if (!b.dryRun) { b.lastComment = text; recordAction(acc.id, b.postUrl); }
    pushHist(b, { status: b.dryRun ? "dry" : "ok", slot, text, template: pickT.i, deleted: res.deleted, foundOld: res.found, shot: res.shot });
  } catch (caught) {
    const err = asError(caught);
    pushHist(b, { status: "failed", slot, error: err.message, shot: err.shot });
    if (noteFailure(acc.id, err)) { b.active = false; log("warn", `Úp bài ${b.label}: Facebook chặn, đã tắt và cho tài khoản nghỉ 24 giờ`); }
  }
  saveDb();
}

export function runBumpNow(bid: string) {
  const b = db().bumps.find((x: { id: string }) => x.id === bid);
  if (!b) throw new Error("không tìm thấy lịch úp");
  return queueOnce(`bump:${bid}`, () => runBump(b, "chạy tay"), b.accountId);
}

/* ───────────────────────── 4. group search + keyword scan ───────────────────────── */

export function startGroupSearch(accountId: string, q: string) {
  const acc = account(accountId);
  if (!acc) throw new Error("chưa chọn tài khoản");
  q = String(q || "").trim();
  if (q.length < 2) throw new Error("nhập từ khoá tìm nhóm");
  const job: GroupJob = { id: id("gs"), kind: "search", accountId, q, status: "running", at: nowIso(), items: [] };
  db().groupScans.unshift(job);
  db().groupScans = db().groupScans.slice(0, 30);
  saveDb();
  enqueueTask(async () => {
    try {
      const joined = new Set((acc.groupsCache?.groups || []).map((g: { id: string }) => String(g.id)));
      job.items = (await searchGroups(acc, q, { headless: headless() })).map((g) => ({ ...g, joined: joined.has(String(g.id)), approval: groupApproval(acc, g.id) }));
      job.status = "done";
    } catch (caught) { const err = asError(caught); job.status = "failed"; job.error = err.message; }
    saveDb();
  }, accountId);
  return job;
}

export function startKeywordScan(accountId: string, groups: GroupDestination[], keywords: string[] = []) {
  const acc = account(accountId);
  if (!acc) throw new Error("chưa chọn tài khoản");
  const gs = (groups || []).map((g) => ({ id: String(g.id), name: String(g.name || g.id) })).filter((g) => g.id).slice(0, 20);
  const kws = list(keywords);
  if (!gs.length) throw new Error("chưa chọn nhóm");
  if (!kws.length) throw new Error("nhập ít nhất một từ khoá (vd: cần mua, báo giá)");
  const job: GroupJob = { id: id("gs"), kind: "scan", accountId, q: kws.join(", "), groups: gs.map((g) => g.name), status: "running", at: nowIso(), items: [], progress: 0 };
  db().groupScans.unshift(job);
  db().groupScans = db().groupScans.slice(0, 30);
  saveDb();
  const nk = kws.map(norm);
  enqueueTask(async () => {
    try {
      for (const g of gs) {
        try {
          const posts = await readGroupFeed(acc, g.id, { limit: 20, headless: headless() });
          for (const p of posts) {
            const t = norm(`${p.text} ${p.imgAlt || ""}`);
            const hit = kws.filter((k, i) => t.includes(nk[i]));
            if (hit.length) job.items.push({ group: g.name, url: p.url, author: p.author, text: String(p.text || "").slice(0, 400), hit, phone: findPhone(p.text) });
          }
        } catch (caught) {
          const err = asError(caught);
          job.errors = [...(job.errors || []), `${g.name}: ${err.message}`];
          if (err.fatal) break;
        }
        job.progress = (job.progress ?? 0) + 1;
        saveDb();
      }
      job.status = "done";
    } catch (caught) { const err = asError(caught); job.status = "failed"; job.error = err.message; }
    saveDb();
  }, accountId);
  return job;
}

export const listGroupScans = () => db().groupScans;

/* ───────────────────────── 4b. tham gia nhóm ───────────────────────── */

export const JOIN_DAILY = 10;

/** Số nhóm tài khoản đã xin vào trong 24 giờ qua (giữ trần riêng, FB khoá nhanh nếu vào ồ ạt). */
export function joinsToday(acc: Record<string, any>, now = Date.now()) {
  return (acc.joinLog || []).filter((t: string) => now - Date.parse(t) < 86400_000).length;
}

/** Ghi trạng thái nhóm vào mọi lượt săn nhóm + groupsCache để thẻ hiện đúng. */
export function markGroup(acc: Record<string, any>, gid: string, state: string, extra = {}) {
  gid = String(gid);
  for (const j of db().groupScans) {
    if (j.kind !== "search" || j.accountId !== acc.id) continue;
    for (const g of j.items) if (String(g.id) === gid) Object.assign(g, { joinState: state, joined: state === "joined", joinAt: nowIso() }, extra);
  }
  if (state === "joined") {
    acc.groupsCache ||= { groups: [] };
    acc.groupsCache.groups ||= [];
    if (!acc.groupsCache.groups.some((g: { id: string }) => String(g.id) === gid)) {
      const src = db().groupScans.flatMap((j: Record<string, any>) => j.items || []).find((g: { id: string }) => String(g.id) === gid);
      acc.groupsCache.groups.push({ id: gid, name: src?.name || gid, url: src?.url || `https://www.facebook.com/groups/${gid}` });
    }
  }
  saveDb();
}

/**
 * Xin vào một hay nhiều nhóm. Chạy nền, cách nhau 40–90 giây, tối đa JOIN_DAILY/ngày
 * mỗi tài khoản. dryRun: chỉ mở trang kiểm có nút, không bấm.
 */
export function joinGroups(accountId: string, groups: GroupDestination[], { dryRun = false } = {}) {
  const acc = account(accountId);
  if (!acc) throw new Error("chưa chọn tài khoản");
  const gs = (Array.isArray(groups) ? groups : [groups]).map((g) => (typeof g === "object" ? g : { id: g }))
    .map((g) => ({ id: String(g.id || "").trim(), url: g.url || "" })).filter((g) => /^[\w.]+$/.test(g.id)).slice(0, 20);
  if (!gs.length) throw new Error("chưa chọn nhóm");
  if (!dryRun) {
    checkAccount(acc.id);
    const left = JOIN_DAILY - joinsToday(acc);
    if (left <= 0) throw new Error(`hôm nay tài khoản đã xin vào ${JOIN_DAILY} nhóm, mai làm tiếp để tránh bị khoá`);
    gs.splice(left);
  }
  for (const g of gs) markGroup(acc, g.id, "queued");
  const r = queueOnce(`join:${acc.id}`, async () => {
    for (const [i, g] of gs.entries()) {
      if (i) await sleep((40 + Math.random() * 50) * 1000);
      try {
        const res = await joinGroup(acc, g.url || g.id, { dryRun, headless: headless() });
        if (!dryRun && !res.already) { acc.joinLog = [nowIso(), ...(acc.joinLog || [])].slice(0, 100); recordAction(acc.id, `join:${g.id}`, { kind: "join" }); }
        markGroup(acc, g.id, res.state, { joinError: "" });
        log("info", `Tham gia nhóm ${g.id}: ${res.state}${dryRun ? " (thử)" : ""}`);
      } catch (caught) {
        const err = asError(caught);
        markGroup(acc, g.id, "failed", { joinError: err.message.slice(0, 200) });
        if (noteFailure(acc.id, err)) { log("warn", "Tham gia nhóm: Facebook chặn, dừng và cho tài khoản nghỉ 24 giờ"); break; }
      }
    }
  });
  if (r.already) throw new Error("tài khoản này đang xin vào nhóm, chờ lượt trước xong");
  return { queued: gs.length, dryRun, left: dryRun ? null : JOIN_DAILY - joinsToday(acc) - gs.length };
}


/* ───────────────────────────── scheduler ───────────────────────────── */

function hhmm(d = new Date()) { return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

function tick() {
  const now = Date.now();
  const d = db();
  for (const r of d.rotations) {
    if (r.status === "rewriting" && !rewriting.has(`rw:${r.id}`)) startRewrite(r, "missing"); // khởi động lại giữa chừng: chỉ viết nhóm còn thiếu
    if (r.status !== "running") continue;
    if (Date.parse(r.nextAt || 0) <= now) queueOnce(`rot:${r.id}`, () => rotationStep(r), r.accountId);
  }
  for (const r of d.radars) {
    if (!r.active) continue;
    if (!r.lastRunAt || now - Date.parse(r.lastRunAt) >= r.intervalMin * 60_000) runRadarNow(r.id);
  }
  const t = hhmm();
  const day = new Date().toDateString();
  for (const b of d.bumps) {
    if (!b.active) continue;
    // Fire each slot once per day, within 20 minutes after its time (survives short restarts).
    for (const slot of b.times) {
      const [h, m] = slot.split(":").map(Number);
      const due = new Date(); due.setHours(h, m, 0, 0);
      const key = `${day}|${slot}`;
      if (now >= due.getTime() && now - due.getTime() < 20 * 60_000 && b.lastSlot !== key && t >= slot) {
        b.lastSlot = key;
        saveDb();
        queueOnce(`bump:${b.id}`, () => runBump(b, slot), b.accountId);
        break;
      }
    }
  }
  // Clear stale "running" scan jobs after a restart.
  for (const j of d.groupScans) if (j.status === "running" && now - Date.parse(j.at) > 2 * 3600_000) { j.status = "failed"; j.error = "bị gián đoạn"; }
}

/** Counts for nav badges. */
export function marketingBadges() {
  const d = db();
  return {
    rotate: d.rotations.filter((r: { status: string }) => r.status === "running").length,
    leads: d.leads.filter((l: { status: string }) => l.status === "new").length,
    bump: d.bumps.filter((b: { active: boolean }) => b.active).length,
  };
}

export function startMarketing() {
  // Nhịp do src/queue/tasks.js giữ. Rotations bị gián đoạn lúc khởi động lại vẫn giữ
  // nextAt nên tự chạy tiếp ở nhịp kế tiếp.
  tasks.registerTicker("marketing", 15_000, () => {
    try { tick(); } catch (caught) { const err = asError(caught); log("error", `[marketing] tick: ${err.message}`); }
  });
}
