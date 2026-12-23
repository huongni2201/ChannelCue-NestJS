import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, noFormula } from "../../../infrastructure/util.js";
import { variantCount } from "../../../infrastructure/spin.js";
import { assertAutomation, checkAccount, quota, recordAction, noteFailure } from "../accounts/guard.js";
import { authorName, draftFromAi, draftFromTemplate, snippet } from "./outreach-drafting.js";
import { DM_LIMITS, MAX_ITEMS, MAX_LEN, allTemplates, db, getSettings } from "./outreach-settings.js";
export { DM_LIMITS, MAX_ITEMS, MAX_LEN, INTENT_SIGNS, detectIntent, DEFAULT_TEMPLATES, INTENT_TEMPLATES, PHONE_TEMPLATE, DEFAULT_SETTINGS, BUILTIN_TEMPLATES, allTemplates, getSettings, saveSettings } from "./outreach-settings.js";
export { buildContext, templateFits, chooseTemplate, draftFromTemplate, previewTemplate, draftFromAi } from "./outreach-drafting.js";

/* --------------------------------- hàng đợi -------------------------------- */

const STATUSES = ["draft", "approved", "sending", "sent", "failed", "skipped"];

function itemFromLead(lead: Record<string, any>, draft: Record<string, any>, extra: {accountId?: string} = {}) {
  return {
    id: id("dm"),
    leadId: lead?.id || null,
    accountId: extra.accountId || null,
    author: authorName(lead),
    profileUrl: lead?.authorUrl || lead?.profileUrl || "",
    postUrl: lead?.postUrl || "",
    phone: (lead?.phones || [])[0] || "",
    groupId: lead?.groupId || "",
    groupName: lead?.groupName || "",
    snippet: snippet(lead?.text, 200),
    text: draft.text,
    source: draft.model ? "ai" : "template",
    model: draft.model || "",
    template: draft.template || "",
    status: "draft",
    attempts: 0,
    threadUrl: "",
    error: "",
    createdAt: nowIso(),
    draftedAt: nowIso(),
    approvedAt: "",
    sentAt: "",
  };
}

/**
 * Soạn tin cho một loạt lead.
 * input: { leadIds?: string[], limit?: number, accountId?: string, useAi?: boolean }
 * Trả { created, skipped, items }.
 */
export async function draftBatch(input: {limit?: number; leadIds?: string[]; useAi?: boolean; accountId?: string} = {}) {
  const d = db();
  const settings = getSettings();
  const limit = Math.max(1, Math.min(Math.floor(Number(input.limit) || 10), 100));

  // Lead nguồn: ưu tiên danh sách chỉ định, không thì lấy lead mới nhất.
  let leads = Array.isArray(input.leadIds) && input.leadIds.length
    ? (d.leads || []).filter((l: { id: string }) => input.leadIds?.includes(l.id))
    : (d.leads || []).slice(0, limit * 3);

  if (settings.requirePhone) leads = leads.filter((l: { phones: string[] }) => (l.phones || []).length);

  // Không soạn cho lead đã có tin đang chờ/gửi/đã gửi.
  const busy = new Set(
    d.outreach.items.filter((it: { status: string }) => ["draft", "approved", "sending", "sent"].includes(it.status)).map((it: { leadId: string }) => it.leadId),
  );
  leads = leads.filter((l: { id: string }) => l?.id && !busy.has(l.id));

  const created: ReturnType<typeof itemFromLead>[] = [];
  const skipped: {leadId: string; reason: string}[] = [];
  for (const lead of leads) {
    if (created.length >= limit) break;
    let draft;
    if (input.useAi ?? settings.useAi) {
      try {
        draft = await draftFromAi(lead, settings);
      } catch (caught) {
        const err = asError(caught);
        log("warn", `soạn tin AI thất bại, dùng mẫu: ${err.message}`);
        draft = draftFromTemplate(lead, settings);
      }
    } else {
      draft = draftFromTemplate(lead, settings);
    }
    if (!draft.text) {
      skipped.push({ leadId: lead.id, reason: "mẫu tin rỗng" });
      continue;
    }
    const item = itemFromLead(lead, draft, { accountId: input.accountId });
    d.outreach.items.unshift(item);
    created.push(item);
  }

  d.outreach.items = d.outreach.items.slice(0, MAX_ITEMS);
  saveDb();
  if (created.length) log("info", `soạn ${created.length} tin nhắn chăm khách`);
  return { created: created.length, skipped: skipped.length, items: created, reasons: skipped };
}

export function listItems({ status, q, limit = 100 }: {status?: string | null; q?: string | null; limit?: number | string | null} = {}) {
  const items = db().outreach.items || [];
  let out = items;
  if (status && STATUSES.includes(status)) out = out.filter((x: { status: string }) => x.status === status);
  if (q) {
    const s = String(q).toLowerCase();
    out = out.filter((x: { author: string; phone: string; text: string; groupName: string; snippet: string }) =>
      [x.author, x.phone, x.text, x.groupName, x.snippet].some((v) => String(v || "").toLowerCase().includes(s)),
    );
  }
  return out.slice(0, Math.max(1, Math.min(Number(limit) || 100, 500)));
}

export function getItem(itemId: string) {
  return (db().outreach.items || []).find((x: { id: string }) => x.id === itemId) || null;
}

export function updateItem(itemId: string, patch: Record<string, string> = {}) {
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it) throw new Error("không tìm thấy tin nhắn");
  if (it.status === "sending") throw new Error("tin này đang được gửi, đợi xong rồi sửa");
  if (typeof patch.text === "string") it.text = patch.text.slice(0, MAX_LEN);
  if (typeof patch.accountId === "string") it.accountId = patch.accountId;
  if (STATUSES.includes(patch.status)) it.status = patch.status;
  if (typeof patch.error === "string") it.error = patch.error.slice(0, 500);
  saveDb();
  return it;
}

/** Duyệt để cho phép gửi. */
export function approve(ids: string[]) {
  const d = db();
  const list = Array.isArray(ids) ? ids : [ids];
  const out: Record<string, unknown>[] = [];
  for (const it of d.outreach.items) {
    if (!list.includes(it.id)) continue;
    if (!["draft", "failed"].includes(it.status)) continue;
    it.status = "approved";
    it.approvedAt = nowIso();
    out.push(it);
  }
  saveDb();
  return out;
}

export function skip(ids: string[]) {
  const d = db();
  const list = Array.isArray(ids) ? ids : [ids];
  const out: Record<string, unknown>[] = [];
  for (const it of d.outreach.items) {
    if (!list.includes(it.id)) continue;
    if (it.status === "sent") continue;
    it.status = "skipped";
    out.push(it);
  }
  saveDb();
  return out;
}

export function remove(itemId: string) {
  const d = db();
  const before = d.outreach.items.length;
  d.outreach.items = d.outreach.items.filter((x: { id: string }) => x.id !== itemId);
  saveDb();
  return before !== d.outreach.items.length;
}

/** Xoá toàn bộ tin đã huỷ/đã gửi (dọn danh sách). */
export function clear({ statuses = ["skipped", "sent", "failed"] } = {}) {
  const d = db();
  const before = d.outreach.items.length;
  d.outreach.items = d.outreach.items.filter((x: { status: string }) => !statuses.includes(x.status));
  saveDb();
  return before - d.outreach.items.length;
}

/* --------------------------------- gửi tin -------------------------------- */

/**
 * Lấy danh sách tin đủ điều kiện gửi ngay, đã trừ hạn mức.
 * Trả { items, blocked } — blocked nêu lý do nếu không gửi được.
 */
export function claimSendable({ accountId = null, limit = null } = {}) {
  const d = db();
  const settings = getSettings();
  let max = Math.max(1, Math.min(Math.floor(Number(limit) || settings.perRun || DM_LIMITS.perRun), 50));
  const picked: Record<string, unknown>[] = [];
  const blocked: {id: string; reason: string}[] = [];

  // Cắt lượt chạy đúng bằng phần hạn mức còn lại, để không vượt trần giữa đường.
  if (accountId) {
    const q = quota(accountId, { kind: "dm", hourly: settings.hourly, daily: settings.daily });
    if (q.left === 0) {
      return {
        items: [],
        blocked: [{ id: null, reason: `tài khoản đã hết hạn mức nhắn tin (đã gửi ${q.usedDay}/${q.daily} trong 24 giờ)` }],
      };
    }
    max = Math.min(max, q.left);
  }

  for (const it of d.outreach.items) {
    if (picked.length >= max) break;
    if (it.status !== "approved") continue;
    if (accountId && it.accountId && it.accountId !== accountId) continue;
    if (!it.profileUrl && !it.leadId) {
      blocked.push({ id: it.id, reason: "thiếu link hồ sơ để mở hộp thư" });
      continue;
    }
    const acc = accountId || it.accountId;
    if (acc) {
      try {
        checkAccount(acc, Date.now(), { kind: "dm", hourly: settings.hourly, daily: settings.daily });
      } catch (caught) {
        const err = asError(caught);
        blocked.push({ id: it.id, reason: err.message });
        break; // hết hạn mức thì dừng cả lượt
      }
    }
    it.status = "sending";
    it.sendingAt = nowIso();
    it.attempts = (it.attempts || 0) + 1;
    picked.push(it);
  }
  saveDb();
  return { items: picked, blocked };
}

export function markSent(itemId: string, { threadUrl = "" } = {}) {
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it) throw new Error("không tìm thấy tin nhắn");
  it.status = "sent";
  it.sentAt = nowIso();
  delete it.sendingAt;
  it.error = "";
  if (threadUrl) it.threadUrl = threadUrl;
  if (it.accountId) recordAction(it.accountId, it.threadUrl || it.profileUrl || it.postUrl, { kind: "dm" });
  saveDb();
  return it;
}

export function markFailed(itemId: string, err: unknown) {
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it) return null;
  it.status = "failed";
  it.error = String((err instanceof Error ? err.message : err) || "lỗi không rõ").slice(0, 500);
  delete it.sendingAt;
  if (it.accountId) noteFailure(it.accountId, it.error);
  saveDb();
  return it;
}

/** Trả tin về trạng thái chờ nếu lượt gửi bị huỷ giữa đường. */
export function releaseStale({ olderThanMs = 5 * 60_000 } = {}) {
  const d = db();
  const now = Date.now();
  let n = 0;
  for (const it of d.outreach.items) {
    if (it.status !== "sending") continue;
    const at = Date.parse(it.sendingAt || it.approvedAt || it.draftedAt || it.createdAt) || now;
    if (now - at >= olderThanMs) {
      it.status = "approved";
      delete it.sendingAt;
      n += 1;
    }
  }
  if (n) saveDb();
  return n;
}

/* -------------------------------- thống kê -------------------------------- */

export function stats() {
  const d = db();
  const items = d.outreach.items || [];
  const by = Object.fromEntries(STATUSES.map((s) => [s, items.filter((x: { status: string }) => x.status === s).length]));
  const sentToday = items.filter(
    (x: { status: string; sentAt: string }) => x.status === "sent" && x.sentAt && Date.now() - Date.parse(x.sentAt) < 86400_000,
  ).length;
  const settings = getSettings();
  return {
    total: items.length,
    ...by,
    sentToday,
    limits: { hourly: settings.hourly, daily: settings.daily, perRun: settings.perRun },
    leftToday: Math.max(0, settings.daily - sentToday),
    autoSend: settings.autoSend,
    useAi: settings.useAi,
    // Số biến thể có thể tràn số thực (10^40). Chặn trần để API luôn trả số dùng được.
    variantCount: Math.min(variantCount(allTemplates(settings).join(" ")), 1_000_000_000),
  };
}

/* --------------------------------- gửi thật -------------------------------- */

/**
 * Rút ra đích mở hội thoại Messenger từ một lead.
 *
 * Facebook nhận cả id số (`profile.php?id=1000...`) và tên riêng
 * (`facebook.com/ten.rieng`) trong `/messages/t/<x>`. Ưu tiên id số vì ổn định
 * hơn khi người dùng đổi username.
 */
export function dmTarget(item: Record<string, any>) {
  const url = String(item?.profileUrl || item?.threadUrl || "");
  const numeric = url.match(/profile\.php\?id=(\d+)/)?.[1] || url.match(/\/messages\/t\/(\d+)/)?.[1];
  if (numeric) return { userId: numeric, threadId: numeric };
  const vanity = url.match(/facebook\.com\/([A-Za-z0-9.]{3,})/)?.[1];
  if (vanity && !["messages", "profile.php", "groups", "watch", "photo"].includes(vanity)) {
    return { userId: vanity, threadId: null };
  }
  const lead = (db().leads || []).find((l: { id: string }) => l.id === item?.leadId);
  const leadNumeric = String(lead?.authorUrl || "").match(/profile\.php\?id=(\d+)/)?.[1];
  if (leadNumeric) return { userId: leadNumeric, threadId: leadNumeric };
  return { userId: null, threadId: null };
}

/**
 * Đưa MỘT tin đã duyệt vào hàng đợi để trình duyệt của app gửi thật.
 *
 * Tách khỏi `claimSendable` (vốn lấy cả lô) vì nút "Gửi ngay" chỉ gửi một tin và
 * người dùng cần biết ngay kết quả. Vẫn đi qua đúng `quota`/`checkAccount` nên
 * không lách được hạn mức.
 */
export async function queueSend(itemId: string, { accountId = null } = {}) {
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it) throw new Error("không tìm thấy tin nhắn");
  if (it.status === "sent") throw new Error("tin này đã gửi rồi");
  if (it.status === "sending") throw new Error("tin này đang được gửi");
  if (it.status !== "approved") throw new Error("phải duyệt tin trước khi gửi");
  if (!String(it.text || "").trim()) throw new Error("tin nhắn rỗng");

  const settings = getSettings();
  // Không chỉ định thì dùng nick đã quét ra khách, hoặc Facebook duy nhất; còn lại bắt chọn để không gửi nhầm nick.
  const fbs = (getDb().accounts || []).filter((a) => a.platform === "facebook");
  const scannedBy = (getDb().leads || []).find((l: { id: string }) => l.id === it.leadId)?.accountId;
  const acc = accountId || it.accountId || scannedBy || (fbs.length === 1 ? fbs[0].id : null);
  if (!acc) throw new Error("chọn tài khoản Facebook để gửi tin này");
  assertAutomation(acc);
  const q = quota(acc, { kind: "dm", hourly: settings.hourly, daily: settings.daily });
  if (q.left === 0) {
    throw new Error(`tài khoản đã hết hạn mức nhắn tin (${q.usedDay}/${q.daily} trong 24 giờ)`);
  }

  const target = dmTarget(it);
  if (!target.userId) {
    throw new Error("thiếu link hồ sơ của khách nên không mở được hội thoại Messenger");
  }

  const { enqueueDmTask } = await import("../platforms/bridge.js");
  const task = enqueueDmTask({
    accountId: acc,
    ref: it.id,
    userId: target.userId,
    text: it.text,
    // Tên khách để đối chiếu tiêu đề hội thoại trước khi gõ — chống
    // trường hợp link hồ sơ sai làm tin nhắn rơi vào người khác.
    author: it.author || "",
  });

  it.status = "sending";
  it.sendingAt = nowIso();
  it.attempts = (it.attempts || 0) + 1;
  it.accountId = acc; // để markSent/markFailed tính hạn mức đúng nick đã gửi
  it.taskId = task.id;
  it.error = "";
  saveDb();
  const { runBrowserTask } = await import("./browser-tasks.js");
  runBrowserTask(task);
  log("info", `Đã xếp tin ${it.id} vào hàng đợi gửi (bridge ${task.id})`, { to: it.author });
  return { item: it, task: { id: task.id, platform: task.platform } };
}

/**
 * Nhận kết quả của một việc gửi tin và cập nhật đúng bản ghi.
 * Trả về bản ghi đã cập nhật (hoặc null nếu không khớp việc nào).
 */
export function applyDmResult(ref: string | null, result: {ok?: boolean; sent?: boolean; error?: string} = {}, sentText = "") {
  if (!ref) return null;
  const ok = result?.ok !== false && result?.sent !== false;
  if (!ok) return markFailed(ref, result?.error || "không gửi được");
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === ref);
  if (!it) return null;
  if (sentText) it.text = sentText;   // lịch sử ghi đúng nội dung đã gõ cho khách
  const target = dmTarget(it);
  return markSent(ref, {
    threadUrl: target.userId ? `https://www.facebook.com/messages/t/${target.userId}` : "",
  });
}

export function outreachCsv() {
  const esc = (v: unknown) => `"${noFormula(String(v ?? "")).replace(/"/g, '""')}"`;
  const head = ["Tên", "SĐT", "Nhóm", "Nội dung tin", "Trạng thái", "Nguồn", "Soạn lúc", "Gửi lúc", "Lỗi"];
  const rows = (db().outreach.items || []).map((x: { author: string; phone: string; groupName: string; text: string; status: string; source: string; draftedAt: string; sentAt: string; error: string }) =>
    [x.author, x.phone, x.groupName, x.text, x.status, x.source, x.draftedAt, x.sentAt, x.error].map(esc).join(","),
  );
  return `\ufeff${[head.map(esc).join(","), ...rows].join("\n")}`;
}

/** Lượt gửi bị huỷ: chưa gõ gì thì trả về "đã duyệt"; có thể đã gửi thì đánh lỗi để người dùng tự kiểm tra. */
export function abortSend(itemId: string, reason: string, { maybeSent = false } = {}) {
  const it = db().outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it || it.status === "sent") return;
  it.status = maybeSent ? "failed" : "approved";
  it.error = String(reason).slice(0, 500);
  delete it.sendingAt;
  saveDb();
}
