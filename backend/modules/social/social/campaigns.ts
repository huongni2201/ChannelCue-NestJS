import { asError } from "../../../infrastructure/errors.js";
import { maskPhones } from "./leads.js";
import fs from "node:fs";
import path from "node:path";
import { BACKEND_DIR, getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines as list, foldVi as norm, fieldPicker } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import * as tasks from "../queue/tasks.js";
import { readGroupFeed, engagePost, spin, jitter } from "./browser.js";
import { enqueueTask } from "./publisher.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";
import { askWebChatMessages, resolveTextPurpose, webTextStatus } from "../ai/webchat/run.js";
import { dataBlock } from "../ai/webchat/prompt.js";
import { checkAccount, alreadyCommented, recordAction, noteFailure } from "../accounts/guard.js";
import { getCareMode, enqueueAgentAction } from "./customer-care.js";

/**
 * Chiến dịch chạy theo chế độ chăm sóc chung của app, không theo ô "Chạy thử":
 *  - automatic: chờ duyệt, trừ chiến dịch bật `autoApprove` (khi đó bình luận thật, vẫn qua guard + hạn mức)
 *  - approval:   AI soạn rồi đưa vào hàng chờ duyệt, Duyệt mới đăng
 *  - tay:     ô Chạy thử thì chỉ thử, còn lại vào hàng chờ duyệt — không tự đăng
 */
export function campaignHow(c: Record<string, any>) {
  const mode = getCareMode();
  if (mode === "automatic") return c.autoApprove === true ? "live" : "queue";
  if (mode === "review") return "queue";
  return c.dryRun ? "dry" : "queue";
}

const words = (t: string) => new Set(norm(t).split(/\W+/).filter((w) => w.length > 2));
function overlap(a: string, b: string) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); }

export const DEFAULT_AI_PROMPT = fs.readFileSync(path.join(BACKEND_DIR, "modules", "social", "comment-prompt.txt"), "utf8").trim();

/** Lời nhắc + hồ sơ/giọng doanh nghiệp + câu gần đây (để khỏi lặp). */
export function commentSystemPrompt(prompt: string, brief: string, recent: string[]) {
  return [
    prompt,
    brief && `THÔNG TIN DOANH NGHIỆP VÀ GIỌNG VĂN (để tham khảo, vẫn theo quy tắc ở trên; không chép nguyên, không để lộ ghi chú nội bộ):\n${brief}`,
    recent.length && `CÁC BÌNH LUẬN GẦN ĐÂY (KHÔNG lặp lại cách mở đầu, ý hay câu CTA):\n- ${recent.join("\n- ")}`,
  ].filter(Boolean).join("\n\n");
}

/**
 * Keyword comment campaigns: every `intervalMin`, read the newest posts of each
 * group, and comment (spintax) on posts containing a keyword — once per post,
 * at most `dailyLimit` comments per day.
 *
 * campaign = { id, name, accountId, groups:[{id,name}], keywords[], comments[],
 *              intervalMin, dailyLimit, active, dryRun, lastRunAt, done:{postUrl:at}, history:[] }
 */
const MIN_INTERVAL = 10;
const running = new Set();

function db() {
  const d = getDb();
  d.campaigns ||= [];
  return d;
}


function clean(input: Record<string, any>, prev: {dryRun?: boolean; id?: string} = {}) {
  const pick = fieldPicker(input, prev);
  const c = {
    name: String(pick("name", "")).trim() || "Chiến dịch",
    accountId: String(pick("accountId", "")),
    groups: (pick("groups", []) || []).map((g: { id: string; name: string }) => ({ id: String(g.id), name: String(g.name || "") })).filter((g: { id: string }) => g.id),
    keywords: list(pick("keywords", [])),
    comments: list(pick("comments", [])),
    intervalMin: Math.max(MIN_INTERVAL, Number(pick("intervalMin", 30)) || 30),
    dailyLimit: Math.min(50, Math.max(1, Number(pick("dailyLimit", 5)) || 5)),
    active: !!pick("active", false),
    dryRun: !!pick("dryRun", false),
    autoApprove: pick("autoApprove", false) === true,
    aiMode: !!pick("aiMode", false),
    aiPrompt: String(pick("aiPrompt", "") || "").trim() || DEFAULT_AI_PROMPT,
    model: String(pick("model", "") || "").trim(),
    actAs: (() => { const v = pick("actAs", [""]); const a = (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "")); if (!a.length) throw new Error("chọn ít nhất một danh tính để bình luận"); return [...new Set(a)]; })(),
    images: list(pick("images", [])).filter((u) => /^\/media\//.test(u)),
    imageRate: Math.min(100, Math.max(0, Number(pick("imageRate", 0)) || 0)),
    reaction: ["", "like", "love", "care", "haha", "wow"].includes(pick("reaction", "")) ? pick("reaction", "") : "",
  };
  if (!getDb().accounts.some((a) => a.id === c.accountId)) throw new Error("chưa chọn tài khoản");
  if (!c.groups.length) throw new Error("chưa chọn nhóm");
  if (!c.aiMode && !c.comments.length) throw new Error("chưa có nội dung bình luận");
  if (c.autoApprove && !(prev as { autoApprove?: boolean }).autoApprove && input.confirmLive !== true) throw new Error("đăng không cần duyệt cần xác nhận");
  const goingLive = !c.dryRun && (prev.dryRun !== false || !prev.id);
  if (goingLive && input.confirmLive !== true) throw new Error("chạy thật cần xác nhận: hãy chạy thử trước, rồi bỏ ô Chạy thử và bấm xác nhận");
  return c;
}

export function listCampaigns() {
  return db().campaigns.map((c: Record<string, any>) => ({ ...c, done: undefined, doneCount: Object.keys(c.done || {}).length, running: running.has(c.id), how: campaignHow(c) }));
}
export function createCampaign(input: Record<string, any>) {
  const c = { id: id("camp"), ...clean(input), createdAt: nowIso(), lastRunAt: null, done: {}, history: [] };
  db().campaigns.push(c);
  saveDb();
  return c;
}
export function updateCampaign(cid: string, patch: Record<string, any>) {
  const c = db().campaigns.find((x: { id: string }) => x.id === cid);
  if (!c) throw new Error("không tìm thấy chiến dịch");
  Object.assign(c, clean(patch, c));
  saveDb();
  return c;
}
export function deleteCampaign(cid: string) {
  const d = db();
  d.campaigns = d.campaigns.filter((x: { id: string }) => x.id !== cid);
  for (const a of d.approvals || []) {
    if (a.status === "pending" && a.args?.campaignId === cid) { a.status = "rejected"; a.doneAt = nowIso(); }
  }
  saveDb();
  return { ok: true };
}

export function todayCount(c: Record<string, any>) {
  const day = new Date().toDateString();
  // Đếm theo bài: bình luận chờ duyệt có một dòng lúc xếp hàng và một dòng lúc đăng.
  const counted = (c.history || []).filter((h: { status: string; at: string }) => (h.status === "ok" || h.status === "dry" || h.status === "queued") && new Date(h.at).toDateString() === day);
  return new Set(counted.map((h: { url?: string; at: string }) => h.url || h.at)).size;
}

function record(c: Record<string, any>, entry: Record<string, any>) {
  c.history = [{ at: nowIso(), ...entry }, ...(c.history || [])].slice(0, 200);
  saveDb();
}

/** AI trả SKIP = không giúp được bài này: ghi đã xử lý để lượt sau không hỏi lại. */
export function skipPost(c: Record<string, any>, url: string, group: string, text: string): boolean {
  if (!/^skip\W*$/i.test(text.trim())) return false;
  (c.done ||= {})[url] = nowIso();
  record(c, { status: "skipped", group, url, note: "AI thấy không giúp được bài này" });
  return true;
}

export async function runCampaign(c: Record<string, any>, io = { readGroupFeed, engagePost, jitter }) {
  const activity = startActivity("campaign", { ref: c.id, title: `Chiến dịch ${c.name}`, total: c.groups?.length || 0 });
  try {
    await campaignRound(c, io, activity);
  } finally {
    activity.end();
  }
}

async function campaignRound(c: Record<string, any>, io: { readGroupFeed: typeof readGroupFeed; engagePost: typeof engagePost; jitter: typeof jitter }, activity: ReturnType<typeof startActivity>) {
  const account = getDb().accounts.find((a) => a.id === c.accountId);
  if (!account) {
    // Tài khoản bị xoá: tắt chiến dịch luôn, không thì vòng 60s báo lỗi mãi (loi.log 174 dòng).
    c.active = false;
    record(c, { status: "failed", error: "tài khoản đã bị xoá — đã tạm dừng chiến dịch, chọn tài khoản khác rồi bật lại" });
    log("warn", `Chiến dịch ${c.name}: tài khoản đã bị xoá, đã tạm dừng`);
    return;
  }
  if (c.aiMode) {
    const ai = webTextStatus("write");
    if (!ai.ready) throw new Error(ai.problem || "chưa cấu hình AI ở Cài đặt để AI viết bình luận");
  }
  const how = campaignHow(c);
  const dry = how === "dry";
  // Người dùng tắt chiến dịch hay đổi chế độ giữa lượt thì dừng trước bình luận kế tiếp.
  const wasActive = c.active;
  const exists = () => db().campaigns.some((x: { id: string }) => x.id === c.id);
  const saved = exists();
  // Đổi tài khoản, nhóm hay nội dung giữa lượt cũng dừng: lượt cũ còn giữ tài khoản cũ, lượt sau chạy cấu hình mới.
  const setup = () => JSON.stringify([c.accountId, c.actAs, c.groups, c.keywords, c.comments, c.aiMode, c.aiPrompt, c.model, c.images, c.imageRate, c.reaction]);
  const began = setup();
  const stopped = () => (saved && !exists()) || (wasActive && !c.active) || campaignHow(c) !== how || setup() !== began;
  const auto = getCareMode() === "automatic";
  c.lastRunAt = nowIso();
  saveDb();
  const kws = c.keywords.map(norm);
  for (const [gi, g] of c.groups.entries()) {
    if (stopped()) return;
    if (todayCount(c) >= c.dailyLimit) { record(c, { status: "skip", group: g.name, note: "đã đủ giới hạn hôm nay" }); return; }
    activity.step(`Đang đọc nhóm ${g.name}`, gi + 1);
    let posts;
    try {
      posts = await io.readGroupFeed(account, g.id, { limit: 15, actAs: c.actAs[0] || "", headless: getDb().settings.browserHeadless !== false });
    } catch (caught) {
      const err = asError(caught);
      record(c, { status: "failed", group: g.name, error: `đọc nhóm lỗi: ${err.message}` });
      activity.fail(err.message);
      if (err.fatal) return;
      continue;
    }
    const hits = posts.filter((p) => !c.done?.[p.url] && (dry || !alreadyCommented(p.url)) && (!kws.length || kws.some((k: string) => norm(p.text).includes(k))));
    record(c, { status: "scan", group: g.name, note: `đọc ${posts.length} bài, ${hits.length} bài khớp` });
    for (const p of hits) {
      if (todayCount(c) >= c.dailyLimit) break;
      if (stopped()) return;
      if (how === "live") {
        try {
          checkAccount(account.id);
          if (auto) (await import("../ai/agent.js")).checkQuota("comments", 1);
        } catch (caught) { const err = asError(caught); record(c, { status: "skip", group: g.name, note: err.message }); return; }
      }
      let text = "";
      activity.step(`${c.aiMode ? "AI đang viết bình luận" : "Đang bình luận"}: ${g.name}`);
      if (c.aiMode) {
        const input = maskPhones([p.text && `Nội dung: ${p.text}`, p.imgAlt && `Mô tả ảnh: ${p.imgAlt}`].filter(Boolean).join("\n"));
        if (!String(p.text || p.imgAlt || "").trim()) { record(c, { status: "skip", group: g.name, url: p.url, note: "bài không có chữ hay mô tả ảnh" }); continue; }
        const recent = (c.history || []).filter((h: { text: string }) => h.text).slice(0, 8).map((h: { text: string }) => h.text);
        const sys = commentSystemPrompt(c.aiPrompt, (await import("../ai/javis.js")).context(), recent);
        try {
          for (let k = 0; k < 2; k++) {
            const r = await askWebChatMessages([{ role: "system", content: sys }, { role: "user", content: dataBlock("Bài viết cần bình luận", input.slice(0, 4000)) }], { purpose: resolveTextPurpose("write"), task: "comment", timeoutMs: 180_000, background: true });
            text = r.text.trim().replace(/^["“]|["”]$/g, "");
            if (!text) throw new Error("AI trả về rỗng");
            if (!recent.some((t: string) => overlap(t, text) > 0.6)) break;
          }
        } catch (caught) { const err = asError(caught); record(c, { status: "failed", group: g.name, url: p.url, error: `AI lỗi: ${err.message}` }); continue; }
      } else text = spin(c.comments[Math.floor(Math.random() * c.comments.length)]);
      if (stopped()) return;
      if (c.aiMode && skipPost(c, p.url, g.name, text)) continue;
      const actAs = c.actAs[Math.floor(Math.random() * c.actAs.length)] || "";
      const img = c.images.length && Math.random() * 100 < c.imageRate ? c.images[Math.floor(Math.random() * c.images.length)] : "";
      const snippet = String(p.text || p.imgAlt || "").slice(0, 120);
      c.done ||= {};
      if (how === "queue") {
        enqueueAgentAction("campaign_comment", { campaignId: c.id, accountId: account.id, url: p.url, text, actAs, image: img, reaction: c.reaction || "", group: g.name, snippet }, { goal: `Chiến dịch ${c.name}` });
        c.done[p.url] = nowIso();
        record(c, { status: "queued", group: g.name, url: p.url, text, actAs, image: img, snippet });
        continue;
      }
      await io.jitter(15_000, 40_000);
      if (stopped()) return;
      // Ghi trước khi đăng: app tắt giữa chừng thì lượt sau không bình luận bài này lần hai.
      if (!dry) { c.done[p.url] = nowIso(); saveDb(); }
      try {
        await io.engagePost(account, p.url, { comment: text, actAs, image: img ? path.join(MEDIA_DIR, path.basename(img)) : "", reaction: c.reaction || "", dryRun: dry, headless: getDb().settings.browserHeadless !== false });
        if (!dry) {
          recordAction(account.id, p.url, { comment: true });
          if (auto) (await import("../ai/agent.js")).useQuota("comments", 1);
        }
        record(c, { status: dry ? "dry" : "ok", group: g.name, url: p.url, text, actAs, image: img, snippet });
      } catch (caught) {
        const err = asError(caught);
        // Chưa rõ đã gửi chưa thì giữ dấu "đã làm"; lỗi chắc chắn chưa gửi thì lượt sau thử lại.
        if (!err.unsure) delete c.done[p.url];
        record(c, { status: "failed", group: g.name, url: p.url, error: err.unsure ? `${err.message}. Bình luận có thể đã lên: kiểm tra trên Facebook.` : err.message });
        if (err.unsure && auto) (await import("../ai/agent.js")).useQuota("comments", 1);
        if (noteFailure(account.id, err, { url: p.url, comment: true })) { c.active = false; saveDb(); log("warn", `Chiến dịch ${c.name}: Facebook chặn, đã tắt chiến dịch và cho tài khoản nghỉ 24 giờ`); return; }
        if (err.fatal) return;
      }
    }
  }
}

/** Đăng một bình luận chiến dịch đã được duyệt trong hàng chờ. */
export async function postCampaignComment(a: Record<string, string> = {}, io = { engagePost }) {
  const account = getDb().accounts.find((x) => x.id === a.accountId);
  if (!account) throw new Error("tài khoản của chiến dịch không còn");
  if (!/^https:\/\/(www|m|web)\.facebook\.com\//.test(String(a.url || ""))) throw new Error("link bài không hợp lệ");
  if (!String(a.text || "").trim()) throw new Error("bình luận đang trống");
  checkAccount(account.id);
  if (alreadyCommented(a.url)) throw new Error("bài này đã được bình luận rồi");
  const img = a.image ? path.join(MEDIA_DIR, path.basename(a.image)) : "";
  const c = db().campaigns.find((x: { id: string }) => x.id === a.campaignId);
  try {
    const run = await tasks.withAccountLock(account.id, "đăng bình luận đã duyệt", () => io.engagePost(account, a.url, { comment: a.text, actAs: a.actAs || "", image: img, reaction: a.reaction || "", dryRun: false, headless: getDb().settings.browserHeadless !== false }));
    if (!run.ok) throw new Error(run.reason);
  } catch (caught) {
    const err = asError(caught);
    noteFailure(account.id, err, { url: a.url, comment: true });
    if (err.unsure) err.message += ". Bình luận có thể đã lên: kiểm tra trên Facebook.";
    if (c) record(c, { status: "failed", group: a.group, url: a.url, error: err.message });
    throw err;
  }
  recordAction(account.id, a.url, { comment: true });
  if (c) { c.done ||= {}; c.done[a.url] = nowIso(); record(c, { status: "ok", group: a.group, url: a.url, text: a.text, actAs: a.actAs, image: a.image, snippet: a.snippet, note: "đã duyệt" }); }
  return { ok: true, url: a.url };
}

export function runCampaignNow(cid: string) {
  const c = db().campaigns.find((x: { id: string }) => x.id === cid);
  if (!c) throw new Error("không tìm thấy chiến dịch");
  if (running.has(cid)) return { queued: true };
  running.add(cid);
  enqueueTask(() =>
    runCampaign(c)
      .catch((err) => { record(c, { status: "failed", error: err.message }); log("error", `Chiến dịch ${c.name}: ${err.message}`); })
      .finally(() => running.delete(cid)),
    c.accountId,
  );
  return { queued: true };
}

function tick() {
  const now = Date.now();
  for (const c of db().campaigns) {
    if (!c.active) continue;
    if (!c.lastRunAt || now - Date.parse(c.lastRunAt) >= c.intervalMin * 60_000) runCampaignNow(c.id);
  }
}

export function startCampaigns() {
  // Nhịp do src/queue/tasks.js giữ (một vòng lặp duy nhất cho cả app). Đăng ký lại là
  // cập nhật chứ không sinh thêm interval, nên gọi 2 lần vẫn an toàn.
  tasks.registerTicker("campaigns", 60_000, tick);
}
