import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list, fieldPicker } from "../../../infrastructure/util.js";
import { isWebProvider, readAiSettings } from "../ai/webchat/settings.js";
import { driverFor } from "../ai/webchat/index.js";
import { rewriteMany } from "../ai/webchat/rewrite.js";
import { aiAccounts, aiCapacity, openBalanced } from "../ai/webchat/pool.js";
import { groupsToRewrite, postText } from "./rotation-text.js";
import { createPost, engagePost, findMyGroupPosts, spin, sleep } from "./browser.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { account, db, headless, num, pushHist, running, toMedia } from "./marketing-shared.js";
import type { RotationEntry } from "./marketing-shared.js";
import { queueOnce } from "./marketing-shared.js";
import { groupApproval, setApproval } from "./marketing-approvals.js";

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
  return { ...r, stats: { total: r.groups.length, ok: count("ok"), pending: count("pending"), skipped: count("skipped"), failed: count("failed"), dry: count("dry"), unsure: count("unsure"), left, rewritten: rw.filter((s) => s === "ok").length, rewriteFailed: rw.filter((s) => s === "failed").length }, eta, running: running.has(`rot:${r.id}`) };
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

export const rewriting = new Set();

const startTime = (r: Record<string, any>) => { const t = Date.parse(r.startAt || ""); return new Date(Number.isFinite(t) && t > Date.now() ? t : Date.now()).toISOString(); };

/** Thiết lập AI đã đủ để chạy: có nhà cung cấp và ít nhất một tài khoản AI cùng loại. Ném lỗi tiếng Việt nếu thiếu. */
function aiReady() {
  const ai = readAiSettings(getDb().settings);
  if (!isWebProvider(ai.provider)) throw new Error("chưa chọn nhà cung cấp AI ở Cài đặt");
  if (!aiAccounts(ai.provider).length) throw new Error("chưa có tài khoản AI nào thuộc nhà cung cấp đã chọn (thêm ở Thêm kênh)");
  return { ai: { ...ai, provider: ai.provider } };
}

export function startRewrite(r: Record<string, any>, mode: "failed" | "missing") {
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
    provider: ai.provider,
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
  if (back === "running") tickRotations();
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
  else if (r.status === "running") tickRotations();
  return rotationView(r);
}

export async function rotationStep(r: Record<string, any>, io = { createPost }) {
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
  if ((fmt === "photo" || fmt === "video") && !media.length) {
    // Ném lỗi thì nhịp nào cũng lỗi lại mà vẫn "đang chạy": tạm dừng và ghi lý do.
    r.status = "paused";
    pushHist(r, { status: "failed", group: g.name, error: "tệp ảnh/video của bài đã bị xoá khỏi máy — sửa lượt đăng và tải lại" });
    saveDb();
    return;
  }
  const entry: RotationEntry = { at: nowIso(), variant: usedRewrite && rw.variant ? rw.variant : vIndex + 1, text: text.slice(0, 300) };
  if (usedRewrite) entry.ai = rw.provider;
  else if (r.aiRewrite) entry.note = "AI lỗi, đăng bản gốc";
  // Ghi dấu trước khi đăng: app tắt giữa chừng thì nhóm này không tự đăng lần hai.
  if (!r.dryRun) { r.results[g.id] = { status: "unsure", at: entry.at, note: "đang đăng — nếu app tắt giữa chừng, mở nhóm kiểm tra" }; saveDb(); }
  try {
    const res = await io.createPost(acc, { type: "group", targetId: g.id }, { text, media, link: fmt === "link" ? r.link : "", background: fmt === "background" ? r.background || 1 : 0, dryRun: r.dryRun, headless: headless() });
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

export function tickRotations(now = Date.now()) {
  const d = db();
  for (const r of d.rotations) {
    if (r.status === "rewriting" && !rewriting.has(`rw:${r.id}`)) startRewrite(r, "missing"); // khởi động lại giữa chừng: chỉ viết nhóm còn thiếu
    if (r.status !== "running") continue;
    if (Date.parse(r.nextAt || 0) <= now) queueOnce(`rot:${r.id}`, () => rotationStep(r), r.accountId);
  }
}
