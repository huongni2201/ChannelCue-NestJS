import { asError } from "../../../infrastructure/errors.js";
import { saveDb } from "../../../infrastructure/store.js";
import { nowIso, splitLines as list } from "../../../infrastructure/util.js";
import { checkGroupApproval, sleep } from "./browser.js";
import { account, headless, queueOnce } from "./marketing-shared.js";

/* ───────────────────────── group approval memory ───────────────────────── */

export function groupApproval(acc: Record<string, any>, gid: string) {
  return acc?.groupMeta?.[gid]?.approval || "unknown";
}

/** Nhãn đã nhớ của các nhóm, để trình soạn đăng nhóm hiển thị. */
export function listApprovals(accountId: string) {
  return account(accountId)?.groupMeta || {};
}

export function setApproval(acc: Record<string, any>, gid: string, approval: string, why: string) {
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
  }, acc.id);
}
