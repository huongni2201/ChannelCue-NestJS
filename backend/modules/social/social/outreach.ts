import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, noFormula } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import { variantCount } from "../../../infrastructure/spin.js";
import { assertAutomation, quota, recordAction, noteFailure } from "../accounts/guard.js";
import { authorName, draftFromAi, draftFromTemplate, snippet } from "./outreach-drafting.js";
import { MAX_ITEMS, MAX_LEN, allTemplates, db, getSettings } from "./outreach-settings.js";
export { DM_LIMITS, MAX_ITEMS, MAX_LEN, INTENT_SIGNS, detectIntent, DEFAULT_TEMPLATES, INTENT_TEMPLATES, PHONE_TEMPLATE, DEFAULT_SETTINGS, BUILTIN_TEMPLATES, allTemplates, getSettings, saveSettings } from "./outreach-settings.js";
export { buildContext, templateFits, chooseTemplate, draftFromTemplate, previewTemplate, draftFromAi } from "./outreach-drafting.js";

/* --------------------------------- hàng đợi -------------------------------- */

const STATUSES = ["draft", "approved", "sending", "sent", "failed", "skipped"];

// Khách đã có tin đang chờ/gửi/đã gửi: không soạn thêm.
const taken = (it: { status: string }) => ["draft", "approved", "sending", "sent"].includes(it.status);

// Tin chưa rõ đã đi chưa. Cùng một người ở bài khác là lead khác nên so cả link hồ sơ.
const unsureFor = (leadId: string | null, profileUrl = "") =>
  db().outreach.items.some((o: { leadId: string; profileUrl?: string; maybeSent?: boolean }) =>
    o.maybeSent && ((!!leadId && o.leadId === leadId) || (!!profileUrl && o.profileUrl === profileUrl)));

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
export function draftBatch(input: {limit?: number; leadIds?: string[]; useAi?: boolean; accountId?: string} = {}, ai = draftFromAi) {
  // Một lượt soạn tại một thời điểm: hai lượt chồng nhau cùng thấy khách chưa có tin.
  const next = drafting.then(() => draftNow(input, ai), () => draftNow(input, ai));
  drafting = next;
  return next;
}
let drafting: Promise<unknown> = Promise.resolve();

async function draftNow(input: {limit?: number; leadIds?: string[]; useAi?: boolean; accountId?: string}, ai: typeof draftFromAi) {
  const d = db();
  const settings = getSettings();
  const limit = Math.max(1, Math.min(Math.floor(Number(input.limit) || 10), 100));

  // Lead nguồn: ưu tiên danh sách chỉ định, không thì lấy lead mới nhất.
  let leads = Array.isArray(input.leadIds) && input.leadIds.length
    ? (d.leads || []).filter((l: { id: string }) => input.leadIds?.includes(l.id))
    : (d.leads || []).slice(0, limit * 3);

  if (settings.requirePhone) leads = leads.filter((l: { phones: string[] }) => (l.phones || []).length);

  // Không soạn cho lead đã có tin đang chờ/gửi/đã gửi.
  const busy = new Set(d.outreach.items.filter(taken).map((it: { leadId: string }) => it.leadId));
  leads = leads.filter((l: { id: string; authorUrl?: string; profileUrl?: string }) => l?.id && !busy.has(l.id) && !unsureFor(l.id, l.authorUrl || l.profileUrl));

  const created: ReturnType<typeof itemFromLead>[] = [];
  const skipped: {leadId: string; reason: string}[] = [];
  const useAi = input.useAi ?? settings.useAi;
  const width = useAi ? (await import("../ai/webchat/run.js")).textConcurrency("write") : 1;
  const draftOne = async (lead: Record<string, any>) => {
    let draft;
    if (useAi) {
      try {
        draft = await ai(lead, settings);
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
      return;
    }
    // Kiểm lại sau khi chờ AI: khách có thể vừa bị xoá hoặc được soạn bằng đường khác.
    const current = (db().leads || []).find((l: { id: string }) => l.id === lead.id);
    if (!current) { skipped.push({ leadId: lead.id, reason: "khách đã bị xoá" }); return; }
    if (d.outreach.items.some((it: { leadId: string; status: string }) => it.leadId === lead.id && taken(it)) || unsureFor(lead.id, current.authorUrl || current.profileUrl)) return;
    const item = itemFromLead(current, draft, { accountId: input.accountId });
    d.outreach.items.unshift(item);
    created.push(item);
    saveDb();   // lưu từng tin: tắt giữa chừng không mất nháp đã tốn lượt AI
  };
  // Lượt đang chờ AI cũng tính vào `limit`, để không soạn dư.
  let next = 0, pending = 0;
  const total = Math.min(limit, leads.length);
  const activity = total ? startActivity("outreach", { ref: "outreach-draft", title: `Soạn ${total} tin chăm khách`, total }) : null;
  const worker = async () => {
    while (next < leads.length && created.length + pending < limit) {
      pending++;
      try { await draftOne(leads[next++]); } finally { pending--; activity?.step("Đã soạn", created.length); }
    }
  };
  try {
    await Promise.all(Array.from({ length: width }, worker));
  } finally {
    activity?.end();
  }

  // Tin đã gửi hoặc chưa rõ là căn cứ chống nhắn trùng: vượt trần chỉ bỏ tin lỗi, tin bỏ qua cũ nhất.
  const kept = (it: { status: string; maybeSent?: boolean }) => taken(it) || !!it.maybeSent;
  let room = MAX_ITEMS - d.outreach.items.filter(kept).length;
  d.outreach.items = d.outreach.items.filter((it: { status: string; maybeSent?: boolean }) => kept(it) || room-- > 0);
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

export function updateItem(itemId: string, patch: Record<string, string> = {}) {
  const d = db();
  const it = d.outreach.items.find((x: { id: string }) => x.id === itemId);
  if (!it) throw new Error("không tìm thấy tin nhắn");
  if (it.status === "sending") throw new Error("tin này đang được gửi, đợi xong rồi sửa");
  if (typeof patch.text === "string") it.text = patch.text.slice(0, MAX_LEN);
  if (typeof patch.accountId === "string") it.accountId = patch.accountId;
  // Chỉ được trả về nháp: duyệt phải qua approve() để kiểm tin chưa rõ đã gửi.
  if (patch.status === "draft" && it.status !== "sent") it.status = "draft";
  if (typeof patch.error === "string") it.error = patch.error.slice(0, 500);
  saveDb();
  return it;
}

/** Duyệt để cho phép gửi. `confirmed`: người dùng tự bấm, đường tự động không truyền. */
export function approve(ids: string[], { confirmed = false } = {}) {
  const d = db();
  const list = Array.isArray(ids) ? ids : [ids];
  const out: Record<string, unknown>[] = [];
  for (const it of d.outreach.items) {
    if (!list.includes(it.id)) continue;
    if (!["draft", "failed"].includes(it.status)) continue;
    // Tin (hoặc khách) có tin chưa rõ đã gửi: chỉ duyệt khi người dùng chọn riêng tin đó, không theo lô hay tự động.
    if ((it.maybeSent || unsureFor(it.leadId, it.profileUrl)) && !(confirmed && list.length === 1)) continue;
    delete it.maybeSent;
    it.status = "approved";
    it.approvedAt = nowIso();
    out.push(it);
  }
  saveDb();
  return out;
}

// Tin đang gửi không bỏ qua hay xoá được: trình duyệt vẫn gửi, mất bản ghi là mất cả hạn mức lẫn dấu đã nhắn.
const SENDING = "tin đang được gửi, đợi gửi xong đã";

export function skip(ids: string[]) {
  const d = db();
  const list = Array.isArray(ids) ? ids : [ids];
  if (list.length === 1 && d.outreach.items.some((x: { id: string; status: string }) => x.id === list[0] && x.status === "sending")) throw new Error(SENDING);
  const out: Record<string, unknown>[] = [];
  for (const it of d.outreach.items) {
    if (!list.includes(it.id)) continue;
    if (it.status === "sent" || it.status === "sending") continue;
    it.status = "skipped";
    out.push(it);
  }
  saveDb();
  return out;
}

export function remove(itemId: string) {
  const d = db();
  if (d.outreach.items.some((x: { id: string; status: string }) => x.id === itemId && x.status === "sending")) throw new Error(SENDING);
  const before = d.outreach.items.length;
  d.outreach.items = d.outreach.items.filter((x: { id: string }) => x.id !== itemId);
  saveDb();
  return before !== d.outreach.items.length;
}

/* --------------------------------- gửi tin -------------------------------- */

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
 * Mỗi lần một tin vì người bấm "Gửi ngay" cần biết ngay kết quả. Vẫn đi qua đúng `quota`/`checkAccount` nên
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
  const fbs = (getDb().accounts || []).filter((a) => a.platform === "facebook" && !a.extra?.pendingLogin);
  const scannedBy = (getDb().leads || []).find((l: { id: string }) => l.id === it.leadId)?.accountId;
  const acc = accountId || it.accountId || scannedBy || (fbs.length === 1 ? fbs[0].id : null);
  if (!acc) throw new Error("chọn tài khoản Facebook để gửi tin này");
  assertAutomation(acc);
  const q = quota(acc, { kind: "dm", hourly: settings.hourly, daily: settings.daily });
  if (q.left === 0) {
    throw Object.assign(new Error(`tài khoản đã hết hạn mức nhắn tin (${q.usedDay}/${q.daily} trong 24 giờ)`), { limit: true });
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
  log("info", `Đã xếp tin ${it.id} vào hàng đợi gửi (bridge ${task.id})`);
  return { item: it, task: { id: task.id, platform: task.platform } };
}

/**
 * Nhận kết quả của một việc gửi tin và cập nhật đúng bản ghi.
 * Trả về bản ghi đã cập nhật (hoặc null nếu không khớp việc nào).
 */
export function applyDmResult(ref: string | null, result: {ok?: boolean; sent?: boolean; maybeSent?: boolean; error?: string} = {}, sentText = "") {
  if (!ref) return null;
  const ok = result?.ok !== false && result?.sent !== false;
  if (!ok) {
    const failed = markFailed(ref, result?.error || "không gửi được");
    if (failed && result?.maybeSent) {
      failed.maybeSent = true;
      // Tin có thể đã đi: vẫn tính vào hạn mức nhắn tin.
      if (failed.accountId) recordAction(failed.accountId, failed.threadUrl || failed.profileUrl || failed.postUrl, { kind: "dm" });
      saveDb();
    }
    return failed;
  }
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
  if (maybeSent) {
    it.maybeSent = true;
    if (it.accountId) recordAction(it.accountId, it.threadUrl || it.profileUrl || it.postUrl, { kind: "dm" });
  }
  it.error = String(reason).slice(0, 500);
  delete it.sendingAt;
  saveDb();
}
