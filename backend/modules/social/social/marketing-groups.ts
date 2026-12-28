import { asError } from "../../../infrastructure/errors.js";
import { saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list, foldVi as norm } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import { readGroupFeed, searchGroups, joinGroup, sleep } from "./browser.js";
import { enqueueTask } from "./publisher.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { account, db, headless, queueOnce } from "./marketing-shared.js";
import type { GroupDestination, GroupJob } from "./marketing-shared.js";
import { groupApproval } from "./marketing-approvals.js";
import { findPhone } from "./marketing-radar.js";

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
    const activity = startActivity("marketing", { ref: job.id, title: `Tìm nhóm «${q}»`, total: 1 });
    activity.step("Đang tìm trên Facebook", 1);
    try {
      const joined = new Set((acc.groupsCache?.groups || []).map((g: { id: string }) => String(g.id)));
      job.items = (await searchGroups(acc, q, { headless: headless() })).map((g) => ({ ...g, joined: joined.has(String(g.id)), approval: groupApproval(acc, g.id) }));
      job.status = "done";
    } catch (caught) { const err = asError(caught); job.status = "failed"; job.error = err.message; activity.fail(err.message); }
    finally { activity.end(); }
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
    const activity = startActivity("marketing", { ref: job.id, title: `Quét từ khoá «${job.q}»`, total: gs.length });
    try {
      for (const [i, g] of gs.entries()) {
        activity.step(`Đang đọc nhóm ${g.name}`, i + 1);
        try {
          const posts = await readGroupFeed(acc, g.id, { limit: 20, headless: headless() });
          for (const p of posts) {
            const t = norm(`${p.text} ${p.imgAlt || ""}`);
            const hit = kws.filter((_k, i) => t.includes(nk[i]));
            if (hit.length) job.items.push({ group: g.name, url: p.url, author: p.author, text: String(p.text || "").slice(0, 400), hit, phone: findPhone(p.text) });
          }
        } catch (caught) {
          const err = asError(caught);
          job.errors = [...(job.errors || []), `${g.name}: ${err.message}`];
          activity.fail(err.message);
          if (err.fatal) break;
        }
        job.progress = (job.progress ?? 0) + 1;
        saveDb();
      }
      job.status = "done";
    } catch (caught) { const err = asError(caught); job.status = "failed"; job.error = err.message; activity.fail(err.message); }
    finally { activity.end(); }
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
  const r = queueOnce(`join:${acc.id}`, async () => {
    const activity = startActivity("marketing", { ref: `join:${acc.id}`, title: `Xin vào ${gs.length} nhóm`, total: gs.length });
    try {
    for (const [i, g] of gs.entries()) {
      if (i) {
        activity.step("Nghỉ 40–90 giây trước nhóm kế tiếp");
        await sleep((40 + Math.random() * 50) * 1000);
      }
      activity.step(`Đang xin vào nhóm ${g.id}`, i + 1);
      try {
        const res = await joinGroup(acc, g.url || g.id, { dryRun, headless: headless() });
        if (!dryRun && !res.already) { acc.joinLog = [nowIso(), ...(acc.joinLog || [])].slice(0, 100); recordAction(acc.id, `join:${g.id}`, { kind: "join" }); }
        markGroup(acc, g.id, res.state, { joinError: "" });
        log("info", `Tham gia nhóm ${g.id}: ${res.state}${dryRun ? " (thử)" : ""}`);
      } catch (caught) {
        const err = asError(caught);
        markGroup(acc, g.id, "failed", { joinError: err.message.slice(0, 200) });
        activity.fail(err.message);
        if (noteFailure(acc.id, err)) {
          for (const rest of gs.slice(i + 1)) markGroup(acc, rest.id, "failed", { joinError: "chưa xin: Facebook chặn giữa lượt" });
          log("warn", "Tham gia nhóm: Facebook chặn, dừng và cho tài khoản nghỉ 24 giờ");
          break;
        }
      }
    }
    } finally {
      activity.end();
    }
  }, acc.id);
  if (r.already) throw new Error("tài khoản này đang xin vào nhóm, chờ lượt trước xong");
  // Đánh dấu sau khi chắc chắn đã xếp được: lượt bị từ chối không được để nhóm kẹt "đang xin vào".
  for (const g of gs) markGroup(acc, g.id, "queued");
  return { queued: gs.length, dryRun, left: dryRun ? null : JOIN_DAILY - joinsToday(acc) - gs.length };
}
