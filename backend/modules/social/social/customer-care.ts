import { asError } from "../../../infrastructure/errors.js";
/**
 * Chế độ chăm sóc — MỘT công tắc cho cả app, thay cho 4 cờ rời rạc
 * (agent.requireApproval, chatbot.autoSuggest, outreach.autoSend, và việc
 * trợ lý AI tự gửi bình luận/tin nhắn).
 *
 *  - "manual"  Người chăm sóc: AI không soạn sẵn, không gửi gì. Mọi hành động
 *              gửi đi mà trợ lý AI muốn làm đều vào hàng chờ duyệt.
 *  - "review"  AI soạn, người duyệt (mặc định): AI soạn câu trả lời, bài, tin
 *              chăm khách; không gì ra ngoài khi chưa bấm Duyệt.
 *  - "automatic" AI chăm sóc: AI tự gửi trong giới hạn an toàn (guard theo ngày).
 *
 * Hàng chờ duyệt thống nhất gom 4 nguồn: hành động của trợ lý AI, bài chờ
 * duyệt, tin chăm khách đang là nháp, câu trả lời AI đã soạn trong hộp thư.
 */
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { hasActiveZaloPersonal, tourPostProblem } from "../../chat-hub/public-api.mjs";
import { autoSendVerdict, needsHuman } from "./auto-reply-policy.js";
import { canAddImages } from "./post-images.js";
import { imagesInProgress, skipManual, waitsForManual, type Post } from "./posts.js";
import { mediaProblem } from "../../../../shared/post-content.js";
import { claimSend } from "./send-lock.js";
import { isAccountLocked } from "../queue/account-locks.js";
import { postKey } from "../accounts/guard.js";
import { liveResults } from "./post-report.js";
import { fieldIdOf, runInField } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";

const MODES = ["manual", "review", "automatic"];
const MODE_LABEL: Record<string, string> = { manual: "Người chăm sóc", review: "AI soạn, tôi duyệt", "automatic": "AI tự chăm sóc" };

/** Các tool của trợ lý AI có gửi thứ gì đó ra ngoài cho người thật. */
export function isSendAction(tool: string) {
  return ["engage", "reply_message", "send_outreach", "join_groups"].includes(tool);
}

function db() {
  const d = getDb();
  d.settings ||= {};
  d.approvals ||= [];
  return d;
}

export function getCareMode() {
  const m = db().settings.careMode;
  return MODES.includes(m) ? m : "review";
}

export function setCareMode(mode: string) {
  if (!MODES.includes(mode)) throw new Error(`chế độ không hợp lệ: ${mode} (chọn thủ công, chờ duyệt hoặc tự động)`);
  const d = db();
  d.settings.careMode = mode;
  d.settings.agent ||= {};
  d.settings.agent.requireApproval = mode !== "automatic";
  d.brain ||= {};
  d.brain.chatbot ||= { autoSuggest: false, persona: "" };
  d.brain.chatbot.autoSuggest = mode !== "manual";
  d.outreach ||= { settings: {}, items: [] };
  (d.outreach.settings ||= {}).autoSend = mode === "automatic";
  saveDb();
  log("info", `Chế độ chăm sóc: ${MODE_LABEL[mode]}`);
  return careState();
}

export function careState() {
  const mode = getCareMode();
  return { mode, label: MODE_LABEL[mode], modes: MODES.map((m) => ({ id: m, label: MODE_LABEL[m] })), pending: listPending().length };
}

/* ------------------------------ hàng chờ duyệt ----------------------------- */

const TOOL_LABEL: Record<string, string> = {
  engage: "Thả cảm xúc / bình luận",
  reply_message: "Trả lời khách",
  send_outreach: "Gửi tin chăm khách",
  join_groups: "Xin vào nhóm",
  campaign_comment: "Bình luận chiến dịch",
};

function summarize(tool: string, a: Record<string, any> = {}) {
  if (tool === "engage") return `${(a.urls || []).length} bài × ${(a.accountIds || []).length} tài khoản${a.comments?.length ? ` — "${String(a.comments[0]).slice(0, 80)}"` : ""}`;
  if (tool === "reply_message") return String(a.text || "");
  if (tool === "send_outreach") return `${(a.ids || []).length} tin`;
  if (tool === "campaign_comment") return String(a.text || "");
  if (tool === "join_groups") return (a.groups || []).map((g: { name: string; id: string }) => g.name || g.id).slice(0, 5).join(", ");
  return "";
}

/** Trợ lý AI muốn gửi nhưng chế độ chưa cho tự gửi → ghi vào hàng chờ. */
export function enqueueAgentAction(tool: string, args = {}, run: {id?: string; goal?: string} = {}) {
  const d = db();
  const item = { id: id("dy"), tool, args, runId: run.id || null, goal: String(run.goal || "").slice(0, 200), at: nowIso(), status: "pending" };
  d.approvals.unshift(item);
  // Cắt lịch sử cũ nhưng không bao giờ bỏ mục còn chờ duyệt.
  d.approvals = d.approvals.filter((x: { status: string }, i: number) => i < 500 || x.status === "pending" || x.status === "running");
  saveDb();
  return { queued: true, approvalId: item.id, note: `chế độ "${MODE_LABEL[getCareMode()]}": đã đưa vào hàng chờ duyệt, chưa gửi gì` };
}

// Cùng cuộc: tin nhắn theo thread; bình luận theo người bình luận trên cùng bài.
const threadOf = (it: Record<string, any>) => `${it.accountId}|${it.threadId || `${it.author}|${it.postUrl || it.url}`}`;

/** `postKey` chỉ nhận id số: `permalink.php?story_fbid=pfbid...` rút còn đường dẫn chung, phải so cả URL. */
const samePost = (a: string, b: string) => {
  const key = postKey(a);
  return key.endsWith(".php") ? a === b : key === postKey(b);
};

/** Bình luận dưới bài app đã đăng cho lĩnh vực khác: nháp lấy từ tài liệu của mặc định nên không tự gửi. */
export function underOtherFieldPost(url: string) {
  return !!url && (db().posts || []).some((p: Post) => fieldIdOf(p) !== DEFAULT_FIELD_ID
    && liveResults(p).some(([, r]) => r.url && samePost(url, r.url)));
}

function inboxVerdict(it: Record<string, any>, inbox: Record<string, any>[], reply = it.suggestion) {
  const at = (x: Record<string, any>) => Date.parse(x.createdAt || x.at || "");
  if (it.autoError) return { auto: false, reason: `gửi tự động lỗi: ${it.autoError} — kiểm tra khách đã nhận chưa rồi mới gửi lại` };
  if (Date.parse(it.autoRetryAt || "") > Date.now()) return { auto: false, reason: "chưa gửi được, đang chờ thử lại" };
  if (underOtherFieldPost(it.postUrl)) return { auto: false, reason: "bình luận dưới bài của lĩnh vực khác" };
  return autoSendVerdict({ ...it, suggestion: reply }, {
    now: Date.now(),
    newerFromSameThread: inbox.some((x) => x !== it && !x.fromSelf && threadOf(x) === threadOf(it) && at(x) >= at(it)),
    zaloHandledByChatHub: hasActiveZaloPersonal(),
    openComplaint: inbox.some((x) => x !== it && x.status === "new" && !x.fromSelf && threadOf(x) === threadOf(it) && needsHuman(x.text)),
  });
}

/** Gom mọi thứ đang chờ người duyệt, mới nhất trước. */
/** App tắt giữa lúc gửi mục đã duyệt: trả về hàng chờ kèm cảnh báo, để người xem quyết định. */
export function recoverApprovals() {
  let n = 0;
  for (const a of db().approvals) {
    if (a.status !== "running") continue;
    a.status = "pending";
    a.error = "app tắt giữa lúc gửi: kiểm tra đã gửi chưa rồi mới duyệt lại";
    n++;
  }
  if (n) saveDb();
  return n;
}

/** Phần app tự đăng của bài đang ở đâu, cho thẻ duyệt. */
function facebookState(p: Post) {
  const results = Object.values<{ error?: string; url?: string }>(p.results ?? {});
  return {
    status: p.status, scheduledAt: p.scheduledAt ?? null, ...(p.retryAfter ? { retryAfter: p.retryAfter } : {}),
    note: p.note || [...new Set(results.map((r) => r.error).filter(Boolean))].join("; "),
    urls: results.map((r) => r.url).filter((url) => url?.startsWith("https://")),
  };
}

export function listPending() {
  const d = db();
  // Gom theo cuộc một lần: mỗi tin chỉ cần so với cuộc của nó, không quét cả hộp thư.
  const threads = new Map<string, Record<string, any>[]>();
  for (const x of d.inbox || []) {
    const list = threads.get(threadOf(x));
    if (list) list.push(x); else threads.set(threadOf(x), [x]);
  }
  const out: {id: string; kind: string; at?: string; [key: string]: unknown}[] = [];
  for (const a of d.approvals) {
    if (a.status !== "pending") continue;
    out.push({ id: `ag:${a.id}`, kind: "agent", title: TOOL_LABEL[a.tool] || a.tool, text: summarize(a.tool, a.args), note: (a.error ? `⚠ ${a.error} · ` : "") + (a.tool === "campaign_comment" ? `${a.goal || "Chiến dịch"} · ${a.args.group || ""} · bài: ${String(a.args.snippet || "").slice(0, 100)}` : a.goal ? `Trợ lý AI · ${a.goal}` : "Trợ lý AI"), url: a.args?.url || "", at: a.at });
  }
  for (const p of d.posts || []) {
    if (p.status !== "review" && !waitsForManual(p)) continue;
    const approvable = p.status === "review" && !!p.targets?.length;
    out.push({ id: `po:${p.id}`, kind: "post", title: approvable ? "Bài chờ duyệt" : "Bài chờ bạn đăng", text: String(p.content || ""), note: [p.imageError && `⚠ Thiếu ảnh, ${p.imageError}`, runInField(fieldIdOf(p), () => tourPostProblem(String(p.content || ""))).replace(/^(?=.)/, "⚠ ")].filter(Boolean).join(" · "), at: p.updatedAt || p.createdAt,
      makingImages: imagesInProgress.has(p.id), canAddImages: canAddImages(p),
      approvable, editable: p.status === "review", contentType: p.contentType, manual: p.manual ?? [], fieldId: fieldIdOf(p),
      ...(p.targets?.length ? { facebook: facebookState(p) } : {}),
      targetNames: (p.targets || []).map((t: { targetName?: string }) => t.targetName).filter(Boolean),
      media: (p.media || []).filter((m: { url?: string }) => m.url).map((m: { name: string; type: string; url: string }) => ({ name: m.name, type: m.type, url: m.url })),
      mediaProblem: mediaProblem(p.contentType, p.media) });
  }
  for (const it of d.outreach?.items || []) {
    if (it.status !== "draft") continue;
    out.push({ id: `ck:${it.id}`, kind: "outreach", title: `Tin chăm khách · ${it.author || "khách"}`, text: String(it.text || ""), note: it.groupName || "", at: it.draftedAt });
  }
  for (const it of d.inbox || []) {
    if (it.status !== "new" || !it.suggestion) continue;
    const verdict = inboxVerdict(it, threads.get(threadOf(it)) || []);
    out.push({ id: `ib:${it.id}`, kind: "inbox", title: `${it.kind === "comment" ? "Trả lời bình luận" : "Trả lời tin nhắn"} · ${it.author || "khách"}`, text: it.suggestion, note: `Khách: ${String(it.text || "").slice(0, 120)}${verdict.auto ? "" : ` · Cần bạn duyệt: ${verdict.reason}`}`, auto: verdict.auto, sources: it.sources || [], at: it.createdAt });
  }
  // Mục không phải bài (trợ lý, chăm khách, hộp thư) là việc của lĩnh vực mặc định.
  return out.map((x): (typeof out)[number] => ({ fieldId: DEFAULT_FIELD_ID, ...x })).sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
}

function split(key: string) {
  const m = /^(ag|po|ck|ib):(.+)$/.exec(String(key || ""));
  if (!m) throw new Error("mã duyệt không hợp lệ");
  return [m[1], m[2]];
}

type SendDeps = { sendReply: (itemId: string, text: string) => Promise<{ status?: string }> };
const defaultSend: SendDeps = { sendReply: async (itemId, text) => (await import("./inbox.js")).sendReply(itemId, text) };

/** Ô "Tự động gửi" của Chăm sóc khách hàng: tắt thì không đường nào được tự gửi tin chăm khách. */
const outreachAutoSend = () => db().outreach?.settings?.autoSend !== false;

/** Trợ lý AI chỉ được tự gửi vào hộp thư khi tin đó cũng đủ điều kiện như nháp tự gửi. */
export function canAutoSend(tool: string, args: Record<string, any>) {
  if (tool === "send_outreach") return outreachAutoSend();
  if (tool !== "reply_message") return true;
  const inbox = db().inbox || [];
  const it = inbox.find((x: { id: string }) => x.id === args.itemId);
  // Kiểm đúng câu trợ lý sắp gửi, không phải nháp đang lưu.
  return !!it && it.status === "new" && inboxVerdict(it, inbox, String(args.text || "")).auto;
}

/** Duyệt = làm thật. `text` cho phép sửa nội dung trước khi gửi. */
export async function approvePending(key: string, { text }: {text?: string} = {}, deps: SendDeps = defaultSend) {
  const [k, rid] = split(key);
  // Ô sửa bị xóa trắng thì báo lỗi, không lặng lẽ gửi bản nháp cũ.
  if (text !== undefined && !String(text).trim()) throw new Error("nội dung đang trống — bấm Bỏ qua nếu không muốn gửi");
  const d = db();
  if (k === "ag") {
    const a = d.approvals.find((x: { id: string; status: string }) => x.id === rid && x.status === "pending");
    if (!a) throw new Error("mục này đã được xử lý hoặc không còn");
    if (text && (a.tool === "reply_message" || a.tool === "campaign_comment")) a.args.text = String(text);
    // Kiểm trước khi đổi trạng thái: tài khoản bận thì mục vẫn chờ duyệt, không thành lỗi.
    if (a.tool === "campaign_comment" && await isAccountLocked(a.args.accountId)) throw new Error("tài khoản đang chạy việc khác, đợi xong rồi duyệt lại");
    a.status = "running"; saveDb();
    try {
      if (a.tool === "campaign_comment") {
        const { checkQuota, useQuota } = await import("../ai/agent.js");
        checkQuota("comments", 1);
        a.result = await (await import("./campaigns.js")).postCampaignComment(a.args);
        useQuota("comments", 1);
      } else {
        const { __runTool } = await import("../ai/agent.js");
        a.result = await __runTool(a.tool, a.args, { id: `approval_${a.id}`, credits: 0, approved: true });
        // Gửi theo lô mà không tin nào vào hàng thì không được ghi là xong.
        const rows = Array.isArray(a.result) ? a.result : [];
        if (rows.length && rows.every((r: { queued?: boolean }) => r.queued === false)) throw new Error(String(rows[0].error));
      }
      a.status = "done";
    } catch (caught) {
      const err = asError(caught);
      if (a.tool === "campaign_comment" && err.unsure) (await import("../ai/agent.js")).useQuota("comments", 1);
      a.status = "failed"; a.error = err.message;
      saveDb();
      throw err;
    }
    a.doneAt = nowIso(); saveDb();
    return { ok: true, result: a.result };
  }
  if (k === "po") {
    const { approvePost } = await import("./posts.js");
    return { ok: true, post: await approvePost(rid, text ? { content: String(text) } : {}) };
  }
  if (k === "ck") {
    const outreach = await import("./outreach.js");
    const it = d.outreach?.items?.find((x: { id: string }) => x.id === rid);
    if (!it) throw new Error("không tìm thấy tin chăm khách");
    // Thẻ cũ: kiểm trước khi sửa gì, để khối catch dưới chỉ trả về nháp tin do chính lượt này duyệt.
    if (it.status !== "draft" && it.status !== "failed") throw new Error("tin này đã được xử lý hoặc đang gửi");
    if (it.maybeSent) throw new Error("tin này có thể đã gửi: kiểm tra Messenger rồi duyệt lại ở tab Chăm khách");
    if (text) outreach.updateItem(rid, { text: String(text) });
    if (!outreach.approve([rid]).length) throw new Error("khách này có tin chưa rõ đã gửi: kiểm tra Messenger rồi duyệt lại ở tab Chăm khách");
    let r;
    try { r = await outreach.queueSend(rid, {}); }
    catch (caught) {
      // Chưa xếp được (hết hạn mức, công tắc dừng…): trả về nháp, không để kẹt ở "approved" vì không gì tự gửi tin đó.
      outreach.updateItem(rid, { status: "draft" });
      throw caught;
    }
    return { ok: true, status: r.item?.status || "approved" };
  }
  const it = d.inbox.find((x: { id: string }) => x.id === rid);
  if (!it) throw new Error("không tìm thấy tin");
  const release = it.status === "new" ? claimSend(`approval:${rid}`) : null;
  if (!release) throw new Error("tin này đã được trả lời hoặc đang gửi");
  try {
    // Hạn mức do sendReply trừ, không trừ thêm ở đây.
    const r = await deps.sendReply(rid, text || it.suggestion);
    return { ok: true, status: r.status };
  } finally {
    release();
  }
}

export async function rejectPending(key: string) {
  const [k, rid] = split(key);
  const d = db();
  // Thẻ có thể cũ (mở ở cửa sổ khác): chỉ bỏ qua mục còn đang chờ.
  const stillPending = (ok: boolean) => { if (!ok) throw new Error("mục này đã được xử lý"); };
  if (k === "ag") {
    const a = d.approvals.find((x: { id: string }) => x.id === rid);
    if (!a) throw new Error("không tìm thấy mục");
    stillPending(a.status === "pending");
    a.status = "rejected"; a.doneAt = nowIso();
  } else if (k === "po") {
    const p = (d.posts || []).find((x: { id: string }) => x.id === rid);
    if (!p) throw new Error("không tìm thấy bài viết");
    stillPending(p.status === "review" || waitsForManual(p));
    if (!skipManual(p)) { p.status = "draft"; p.rejected = true; p.updatedAt = nowIso(); }
  } else if (k === "ck") {
    stillPending(d.outreach?.items?.some((x: { id: string; status: string }) => x.id === rid && x.status === "draft"));
    (await import("./outreach.js")).skip([rid]);
  } else {
    const it = d.inbox.find((x: { id: string }) => x.id === rid);
    if (!it) throw new Error("không tìm thấy tin");
    stillPending(it.status === "new");
    it.suggestion = ""; it.status = "read";
  }
  saveDb();
  return { ok: true };
}

/* --------------------------- tự chăm sóc (automatic) -------------------------- */

/** Bình luận chiến dịch chỉ tự duyệt khi chiến dịch đó bật `autoApprove`. */
function autoApproved(key: string) {
  const d = db();
  const item = d.approvals.find((a: { id: string }) => `ag:${a.id}` === key);
  if (item?.error) return false; // có thể đã gửi: chỉ người dùng mới được duyệt lại
  return (d.campaigns || []).some((c: { id: string; autoApprove?: boolean }) => c.id === item?.args?.campaignId && c.autoApprove === true);
}

let busy = false;
/**
 * Chỉ chạy khi chế độ "automatic": tự gửi câu trả lời AI đã soạn và tin chăm
 * khách nháp. Mỗi vòng tối đa 3 việc, mọi lượt đi qua guard theo ngày của
 * trợ lý — hết hạn mức thì dừng, không cố.
 */
export async function autoTick(deps: SendDeps = defaultSend) {
  if (busy || getCareMode() !== "automatic" || db().settings.automationPaused) return { skipped: true };
  busy = true;
  const done: {id: string; ok: boolean; error?: string}[] = [];
  try {
    const waiting = (key: string) => Date.parse(db().outreach?.items?.find((o: { id: string }) => `ck:${o.id}` === key)?.autoRetryAt || "") > Date.now();
    // Khách đang chờ trả lời đi trước; tin lỗi có hẹn giờ thử lại nên không chiếm chỗ.
    const items = listPending().filter((x) => (x.kind === "inbox" && x.auto) || (x.kind === "outreach" && outreachAutoSend() && !waiting(x.id)) || (x.kind === "agent" && x.title === TOOL_LABEL.campaign_comment && autoApproved(x.id)))
      .sort((a, b) => Number(b.kind === "inbox") - Number(a.kind === "inbox"));
    for (const x of items) {
      if (done.filter((r) => r.ok).length >= 3) break;
      // Mỗi lượt gửi mất nhiều giây: xét lại chế độ và tin ngay trước khi gửi.
      if (getCareMode() !== "automatic" || db().settings.automationPaused) break;
      if (x.kind === "outreach" && !outreachAutoSend()) continue;
      if (x.kind === "inbox" && !listPending().some((y) => y.id === x.id && y.auto)) continue;
      try {
        await approvePending(x.id, {}, deps);
        done.push({ id: x.id, ok: true });
      } catch (caught) {
        const err = asError(caught);
        done.push({ id: x.id, ok: false, error: err.message });
        // Trần của trợ lý và công tắc khẩn chặn mọi việc; hạn mức của một tài khoản chỉ chặn tài khoản đó.
        if (/vượt giới hạn|vượt trần|công tắc khẩn/.test(err.message)) break;
        const retryAt = new Date(Date.now() + 10 * 60_000).toISOString();
        const limited = (caught as { limit?: boolean }).limit;
        // Chắc chắn chưa gửi thì thử lại sau; còn lại có thể đã gửi rồi → để người xem, không tự gửi lần hai.
        if (x.kind === "inbox") {
          const it = db().inbox.find((y: { id: string }) => `ib:${y.id}` === x.id);
          if (it) {
            if (limited || (caught as { notSent?: boolean }).notSent) it.autoRetryAt = retryAt;
            else it.autoError = err.message.slice(0, 200);
            saveDb();
          }
        }
        // queueSend ném lỗi trước khi xếp hàng gửi, nên thử lại sau là an toàn.
        if (x.kind === "outreach") {
          const it = db().outreach.items.find((y: { id: string }) => `ck:${y.id}` === x.id);
          if (it) { it.autoRetryAt = retryAt; it.error = err.message.slice(0, 200); saveDb(); }
        }
      }
    }
    if (done.length) log("info", `Tự chăm sóc: đã xử lý ${done.filter((x) => x.ok).length}/${done.length} việc`);
  } finally {
    busy = false;
  }
  return { done };
}

export async function startCare() {
  const tasks = await import("../queue/tasks.js");
  tasks.registerTicker("customer-care", 120_000, () => autoTick().catch(() => {}));
}
