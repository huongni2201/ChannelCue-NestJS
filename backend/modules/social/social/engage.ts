import { asError } from "../../../infrastructure/errors.js";
import { shotPath } from "../../../infrastructure/media.js";
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import { engagePost, spin, jitter } from "./browser.js";
import { enqueueTask } from "./publisher.js";
import { checkAccount, alreadyCommented, recordAction, noteFailure } from "../accounts/guard.js";

/**
 * Bulk engagement jobs: each selected account reacts and/or comments on each URL.
 * job = { id, createdAt, accountIds[], urls[], reaction, comments[], dryRun,
 *         status: queued|running|done|stopped, items:[{accountId,url,status,at,error,text,shot}] }
 */
/** Tách ra để test thay bằng hàm giả. */
export const io = { engagePost, jitter };
const MAX_ITEMS = 100;
const stopFlags = new Set();

function db() { const d = getDb(); d.engagements ||= []; return d; }

export function listJobs() { return db().engagements.slice(0, 50); }

export function createJob(input: Record<string, any>) {
  const accounts = getDb().accounts;
  const accountIds = list(input.accountIds).filter((a) => accounts.some((x) => x.id === a && x.platform === "facebook"));
  const urls = [...new Set(list(input.urls).filter((u) => /^https?:\/\/([\w-]+\.)?facebook\.com\//i.test(u)))];
  const reaction = String(input.reaction || "");
  const comments = list(input.comments);
  if (!accountIds.length) throw new Error("chưa chọn tài khoản Facebook");
  if (!urls.length) throw new Error("chưa có link bài viết Facebook hợp lệ");
  if (!reaction && !comments.length) throw new Error("chọn cảm xúc hoặc nhập bình luận");
  const items: {accountId: string; url: string; status: string}[] = [];
  for (const url of urls) for (const accountId of accountIds) items.push({ accountId, url, status: "pending" });
  if (items.length > MAX_ITEMS) throw new Error(`tối đa ${MAX_ITEMS} lượt mỗi lần (đang là ${items.length})`);
  if (!input.dryRun && items.length > 20 && input.confirmLive !== true) throw new Error(`${items.length} lượt chạy thật — cần xác nhận`);
  const job = { id: id("eng"), createdAt: nowIso(), accountIds, urls, reaction, comments, dryRun: !!input.dryRun, status: "queued", items };
  db().engagements.unshift(job);
  db().engagements = db().engagements.slice(0, 50);
  saveDb();
  enqueueTask(() => runJob(job.id), job.accountIds);
  return job;
}

export function stopJob(jid: string) {
  const j = db().engagements.find((x: { id: string }) => x.id === jid);
  if (!j) throw new Error("không tìm thấy lượt tương tác");
  stopFlags.add(jid);
  if (j.status === "queued") { j.status = "stopped"; saveDb(); }
  return j;
}

export function deleteJob(jid: string) {
  const d = db();
  const j = d.engagements.find((x: { id: string }) => x.id === jid);
  if (j?.status === "running") throw new Error("đang chạy, hãy dừng trước");
  d.engagements = d.engagements.filter((x: { id: string }) => x.id !== jid);
  saveDb();
  return { ok: true };
}

async function runJob(jid: string) {
  const j = db().engagements.find((x: { id: string }) => x.id === jid);
  if (!j || j.status === "stopped") return;
  j.status = "running"; saveDb();
  const headless = getDb().settings.browserHeadless !== false;
  const activity = startActivity("engage", { ref: jid, title: `Tương tác ${j.items.length} bài`, total: j.items.length });
  try {
  for (const [i, it] of j.items.entries()) {
    if (stopFlags.has(jid)) break;
    if (it.status !== "pending") continue;
    const account = getDb().accounts.find((a) => a.id === it.accountId);
    if (!account) { Object.assign(it, { status: "failed", at: nowIso(), error: "tài khoản đã bị xoá" }); saveDb(); continue; }
    const text = j.comments.length ? spin(j.comments[Math.floor(Math.random() * j.comments.length)]) : "";
    if (!j.dryRun) {
      if (text && alreadyCommented(it.url)) { Object.assign(it, { status: "skip", at: nowIso(), error: "bài này đã được bình luận trước đó" }); saveDb(); continue; }
      try { checkAccount(account.id); } catch (caught) {
        const err = asError(caught);
        j.items.filter((x: { accountId: string; status: string }) => x.accountId === it.accountId && x.status === "pending").forEach((x: Record<string, any>) => Object.assign(x, { status: "skip", at: nowIso(), error: err.message }));
        saveDb(); continue;
      }
    }
    it.status = "running"; it.at = nowIso(); saveDb();
    activity.step(`Đang tương tác: ${it.url}`, i + 1);
    try {
      const r = await io.engagePost(account, it.url, { reaction: j.reaction, comment: text, dryRun: j.dryRun, headless });
      if (!j.dryRun) recordAction(account.id, it.url, { comment: !!text });
      Object.assign(it, { status: j.dryRun ? "dry" : "ok", at: nowIso(), text, already: r.already, shot: shotPath(r.shot) });
    } catch (caught) {
      const err = asError(caught);
      Object.assign(it, { status: "failed", at: nowIso(), text, error: err.unsure ? `${err.message}. Bình luận có thể đã lên: kiểm tra trước khi chạy lại.` : err.message, shot: shotPath(err.shot) });
      activity.fail(`${it.url}: ${err.message}`);
      const blocked = noteFailure(it.accountId, err, { url: it.url, comment: !!text });
      if (err.fatal || blocked) j.items.filter((x: { accountId: string; status: string }) => x.accountId === it.accountId && x.status === "pending").forEach((x: Record<string, any>) => Object.assign(x, { status: "failed", error: blocked ? "Facebook chặn, tài khoản nghỉ 24 giờ" : "tài khoản lỗi đăng nhập" }));
    }
    saveDb();
    if (i < j.items.length - 1 && !stopFlags.has(jid)) {
      activity.step("Nghỉ 20–45 giây trước bài kế tiếp");
      await jitter(20_000, 45_000);
    }
  }
  } finally {
    activity.end();
  }
  j.status = stopFlags.has(jid) ? "stopped" : "done";
  stopFlags.delete(jid);
  saveDb();
}

export function resumeEngagements() {
  for (const j of db().engagements) if (["running", "queued"].includes(j.status)) {
    // Đang chạy thật mà app tắt: có thể đã bình luận rồi → để người kiểm tra, không tự làm lại.
    j.items.forEach((it: { status: string; error?: string }) => {
      if (it.status !== "running") return;
      if (j.dryRun) it.status = "pending";
      else Object.assign(it, { status: "failed", error: "app tắt giữa lúc đăng — mở bài kiểm tra trước khi chạy lại" });
    });
    j.status = "queued";
    enqueueTask(() => runJob(j.id), j.accountIds);
  }
  saveDb();
}
