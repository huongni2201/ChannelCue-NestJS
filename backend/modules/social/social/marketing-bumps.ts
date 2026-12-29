import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list, fieldPicker } from "../../../infrastructure/util.js";
import { bumpPost, spin } from "./browser.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { account, db, headless, num, pushHist, queueOnce, running } from "./marketing-shared.js";

/* ───────────────────────────── 3. bumps ───────────────────────────── */

/** Phần chạm trình duyệt, tách ra để test thay bằng hàm giả (không bao giờ mở Facebook thật). */
export const io = { bumpPost };

const bumpCap = () => num(getDb().settings.bumpDailyCap, 30, 1, 200);

// Bộ đếm ngày riêng: xoá lịch không trả lại lượt, và giữ chỗ trước khi mở trình duyệt để các tài khoản chạy song song không vượt trần.
function bumpDay(): { day: string; n: number } {
  const d = getDb();
  const day = new Date().toDateString();
  if (d.bumpDay?.day !== day) {
    // Chưa có bộ đếm của hôm nay (ngày mới hoặc vừa cập nhật app): lấy từ lịch sử.
    const n = db().bumps.reduce((sum: number, b: Record<string, any>) => sum + (b.history || []).filter((h: { status: string; at: string }) => h.status === "ok" && new Date(h.at).toDateString() === day).length, 0);
    d.bumpDay = { day, n };
  }
  return d.bumpDay;
}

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

export const listBumps = () => ({ items: db().bumps.map(bumpView), today: bumpDay().n, cap: bumpCap() });

export function saveBump(input: Record<string, any>) {
  const d = db();
  const prev = input.id ? d.bumps.find((x: { id: string }) => x.id === input.id) : null;
  const b = cleanBump(input, prev || {});
  if (prev) Object.assign(prev, b);
  else d.bumps.unshift({ id: id("bump"), createdAt: nowIso(), history: [], ...b });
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
    if (bumpDay().n >= bumpCap()) { pushHist(b, { status: "skip", note: `đã đủ ${bumpCap()} lượt úp hôm nay` }); saveDb(); return; }
    try { checkAccount(acc.id); } catch (caught) { const err = asError(caught); pushHist(b, { status: "skip", note: err.message }); saveDb(); return; }
  }
  const used = (b.history || []).filter((h: { text: string }) => h.text).slice(0, Math.max(0, b.comments.length - 1)).map((h: { template: string }) => h.template);
  const pool = b.comments.map((c: string, i: number) => ({ c, i })).filter((x: { i: number }) => !used.includes(x.i));
  const pickT = (pool.length ? pool : b.comments.map((c: string, i: number) => ({ c, i })))[Math.floor(Math.random() * (pool.length || b.comments.length))];
  const text = spin(pickT.c);
  const reserved = b.dryRun ? null : bumpDay();
  if (reserved) { reserved.n++; saveDb(); }
  try {
    const res = await io.bumpPost(acc, b.postUrl, { text, deleteText: b.deleteOld ? b.lastComment || "" : "", dryRun: b.dryRun, headless: headless() });
    if (!b.dryRun) { b.lastComment = text; recordAction(acc.id, b.postUrl); }
    pushHist(b, { status: b.dryRun ? "dry" : "ok", slot, text, template: pickT.i, deleted: res.deleted, foundOld: res.found, shot: res.shot });
  } catch (caught) {
    const err = asError(caught);
    // Chắc chắn chưa gửi thì trả lại chỗ đã giữ.
    if (reserved && !err.unsure) reserved.n--;
    pushHist(b, { status: "failed", slot, error: err.message, shot: err.shot });
    if (noteFailure(acc.id, err, { url: b.postUrl })) { b.active = false; log("warn", `Úp bài ${b.label}: Facebook chặn, đã tắt và cho tài khoản nghỉ 24 giờ`); }
  }
  saveDb();
}

export function runBumpNow(bid: string) {
  const b = db().bumps.find((x: { id: string }) => x.id === bid);
  if (!b) throw new Error("không tìm thấy lịch úp");
  return queueBump(b, "chạy tay", true);
}

/** Hàng đợi chỉ giữ mã lịch: tới lượt mới đọc lại, vì lịch có thể đã bị xoá, tắt hay đổi tài khoản. */
export function queueBump({ id: bid, accountId }: Record<string, any>, slot: string, manual = false) {
  return queueOnce(`bump:${bid}`, async () => {
    const b = db().bumps.find((x: { id: string }) => x.id === bid);
    // Đổi tài khoản thì bỏ lượt: hàng đợi đang giữ khoá của tài khoản cũ.
    if (b && b.accountId === accountId && (manual || b.active)) await runBump(b, slot);
  }, accountId);
}
