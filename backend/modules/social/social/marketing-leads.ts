import { asError } from "../../../infrastructure/errors.js";
import { saveDb } from "../../../infrastructure/store.js";
import { NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { dataBlock, keepsFacts } from "../ai/webchat/prompt.js";
import { nowIso } from "../../../infrastructure/util.js";
import { replyToComment } from "./browser.js";
import { maskPhones } from "./leads.js";
import { askWebChatMessages, resolveTextPurpose } from "../ai/webchat/run.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { account, db, headless, queueOnce } from "./marketing-shared.js";

/** Tách ra để test thay bằng hàm giả. */
export const io = { replyToComment };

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

export async function rewriteLead(lid: string, ask = askWebChatMessages) {
  const l = db().leads.find((x: { id: string }) => x.id === lid);
  if (!l) throw new Error("không tìm thấy khách");
  const r = db().radars.find((x: { id: string }) => x.id === l.radarId);
  const res = await ask([
    { role: "system", content: `Viết lại câu trả lời bình luận Facebook cho người bán "${r?.product || ""}". 1-2 câu, tự nhiên, khác câu cũ, tiếng Việt. Giữ giá, số điện thoại và link của câu cũ. ${NO_INVENT_RULE} Chỉ trả câu trả lời.` },
    { role: "user", content: `${dataBlock("Bình luận của khách", maskPhones(l.text))}\nCâu cũ: ${l.reply}` },
  ], { purpose: resolveTextPurpose("write"), task: "lead-reply", timeoutMs: 180_000 });
  const reply = res.text.trim().replace(/^["“]|["”]$/g, "");
  if (!keepsFacts(l.reply, reply)) throw new Error("Bản AI viết lại bị rỗng hoặc làm mất giá, số điện thoại, link của câu cũ: giữ câu cũ.");
  l.reply = reply;
  saveDb();
  return { ...l, credits: 0, provider: res.provider };
}

/** App tắt giữa lúc gửi: gỡ cờ "đang gửi" và nhắc kiểm tra trước khi gửi lại. */
export function recoverLeadSends() {
  let n = 0;
  for (const l of db().leads || []) {
    if (!l.sending) continue;
    delete l.sending;
    l.error = "app tắt giữa lúc gửi: mở bài kiểm tra trước khi gửi lại";
    n++;
  }
  if (n) saveDb();
  return n;
}

export function sendLeadReply(lid: string, { dryRun = false, reply }: { dryRun?: boolean; reply?: string } = {}) {
  const l = db().leads.find((x: { id: string }) => x.id === lid);
  if (!l) throw new Error("không tìm thấy khách");
  if (reply !== undefined) l.reply = String(reply).slice(0, 1000);
  if (l.status === "sent" && !dryRun) throw new Error("đã trả lời khách này rồi");
  if (!l.commentUrl) throw new Error("bình luận này không có link riêng — mở bài để trả lời tay");
  if (!l.reply.trim()) throw new Error("chưa có câu trả lời");
  const acc = account(l.accountId);
  if (!acc) throw new Error("tài khoản đã bị xoá");
  if (!dryRun) checkAccount(acc.id);
  l.sending = true;
  saveDb();
  return queueOnce(`lead:${lid}`, async () => {
    try {
      const res = await io.replyToComment(acc, l.commentUrl, l.reply, { dryRun, headless: headless(), actAs: l.actAs || "" });
      if (dryRun) l.lastDry = { at: nowIso(), shot: res.shot };
      else { l.status = "sent"; l.sentAt = nowIso(); recordAction(acc.id, l.commentUrl); }
      delete l.error;
    } catch (caught) {
      const err = asError(caught);
      l.error = err.unsure ? `${err.message}. Trả lời có thể đã lên: kiểm tra trên Facebook trước khi gửi lại.` : err.message;
      noteFailure(acc.id, err, { url: l.commentUrl });
    } finally {
      delete l.sending;
      saveDb();
    }
  }, acc.id);
}
