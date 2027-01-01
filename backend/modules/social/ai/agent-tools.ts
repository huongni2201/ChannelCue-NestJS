import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { http } from "../../../infrastructure/http.js";
import { mediaToAttachment, saveMediaBuffer } from "../../../infrastructure/media.js";
import { makeWebMedia } from "./webchat/run.js";
import { listDestinations } from "../accounts/accounts.js";
import { createPost } from "../social/posts.js";
import { tourPostProblem } from "../../chat-hub/public-api.mjs";
import { tick as publishTick, enqueueTask } from "../social/publisher.js";
import { createJob as createEngage } from "../social/engage.js";
import { createCampaign, listCampaigns } from "../social/campaigns.js";
import { readGroupFeed } from "../social/browser.js";
import * as inbox from "../social/inbox.js";
import * as leads from "../social/leads.js";
import * as outreach from "../social/outreach.js";
import * as marketing from "../social/marketing.js";
import { runOpLocked } from "../queue/runner.js";
import * as tiktok from "../platforms/tiktok.js";
import { agentSettings, guard, spend } from "./agent-state.js";
import { inCurrentField } from "../../../infrastructure/fields.js";

/* ---------------- tools ---------------- */

/**
 * Chạy một tool bằng tên + tham số, không qua LLM. Dùng cho test và cho
 * đường "gọi thẳng" khi người dùng bấm nút trong UI. Không bọc guard/spend —
 * chính từng tool đã tự lo.
 */
export async function __runTool(name: string, args = {}, run: Record<string, unknown> = { id: "manual", credits: 0 }) {
  const t = TOOLS[name];
  if (!t) throw new Error(`không có tool tên "${name}"`);
  return t.run(args || {}, run);
}

export function __toolNames() {
  return Object.keys(TOOLS);
}

type AgentTool = { desc: string; args: string; run: (args: Record<string, any>, run: Record<string, any>) => Promise<unknown> };

export const TOOLS: Record<string, AgentTool> = {
  list_channels: {
    desc: "Liệt kê tài khoản và nơi đăng được (trang cá nhân, Page, nhóm) kèm id.",
    args: "{}",
    async run() {
      const out: Record<string, unknown>[] = [];
      for (const a of getDb().accounts) {
        const row: Record<string, unknown> = { accountId: a.id, platform: a.platform, name: a.profileName || a.label };
        if (a.platform === "facebook") {
          let d = await listDestinations(a.id, { cached: true }).catch(() => null);
          // Trợ lý làm việc người dùng giao: chưa từng đọc thì đọc một lần.
          if (d && !d.at) d = await listDestinations(a.id).catch(() => d);
          row.profile = d?.profile?.id;
          row.pages = (d?.pages || []).map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }));
          row.groups = (d?.groups || []).slice(0, 60).map((g: { id: string; name: string }) => ({ id: g.id, name: g.name }));
        }
        out.push(row);
      }
      return out;
    },
  },
  generate_image: {
    desc: "Tạo ảnh bằng AI đã chọn. Trả media_id để đính vào bài.",
    args: '{"prompt":"mô tả chi tiết","aspect_ratio":"1:1|9:16|16:9"}',
    async run(a, run: Record<string, any>) {
      if (!a.prompt) throw new Error("thiếu prompt");
      guard("images", 1);
      const r = await makeWebMedia("image", `Hãy tạo một ảnh theo mô tả sau, tỉ lệ khung hình ${a.aspect_ratio || "1:1"}. Chỉ tạo ảnh, không cần giải thích.\n\n${a.prompt}`);
      const saved = saveMediaBuffer(r.buf, r.type);
      spend(run, 0, "images", 1);
      return { media_id: saved.mediaId, url: saved.url, provider: r.provider };
    },
  },
  generate_video: {
    desc: "Tạo video ngắn bằng AI trình duyệt đã chọn trong Cài đặt (1–10 phút). Trả media_id.",
    args: '{"prompt":"mô tả cảnh","duration":5,"aspect_ratio":"9:16"}',
    async run(a, run: Record<string, any>) {
      if (!a.prompt) throw new Error("thiếu prompt");
      guard("videos", 1);
      const dur = Math.max(5, Math.min(10, Math.round(Number(a.duration) || 5)));
      const r = await makeWebMedia("video", `Hãy tạo một video ngắn khoảng ${dur} giây, tỉ lệ khung hình ${a.aspect_ratio || "9:16"}. Chỉ tạo video, không cần giải thích.\n\n${a.prompt}`);
      const saved = saveMediaBuffer(r.buf, r.type);
      spend(run, 0, "videos", 1);
      return { media_id: saved.mediaId, url: saved.url, provider: r.provider, seconds: dur };
    },
  },
  create_post: {
    desc: "Đăng bài Facebook ngay hoặc hẹn giờ. targets lấy từ list_channels: type=profile (targetId=profile id), page, group.",
    args: '{"content":"nội dung","media_ids":["..."],"targets":[{"accountId":"acc_..","type":"group","targetId":"123","targetName":"Tên"}],"scheduledAt":"ISO, bỏ trống = đăng ngay"}',
    async run(a, run: Record<string, any>) {
      const targets = Array.isArray(a.targets) ? a.targets : [];
      guard("posts", targets.length || 1);
      const media = (a.media_ids || []).map(mediaToAttachment);
      const hasVideo = media.some((m: { type: string }) => m.type.startsWith("video"));
      const at = a.scheduledAt && Date.parse(a.scheduledAt) > Date.now() ? a.scheduledAt : new Date().toISOString();
      const problem = tourPostProblem(String(a.content || ""));
      const p = createPost({ content: a.content || "", media, targets, format: media.length ? (hasVideo ? "video" : "photo") : "status", scheduledAt: at, status: agentSettings().requireApproval || run.readExternal || problem ? "review" : "scheduled", source: "agent" });
      Object.assign(p, { agentRun: run.id });
      saveDb();
      spend(run, 0, "posts", targets.length);
      setTimeout(publishTick, 500);
      if (problem) return { postId: p.id, queued: true, note: `${problem} Bài nằm ở Chờ duyệt, chủ xem lại rồi mới đăng` };
      return { postId: p.id, scheduledAt: at, note: "đã đưa vào hàng chờ đăng; dùng check_posts để xem kết quả" };
    },
  },
  check_posts: {
    desc: "Xem trạng thái các bài gần đây (published/failed/partial) và lỗi từng nơi.",
    args: '{"limit":5}',
    async run({ limit = 5 }) {
      return (getDb().posts || []).filter(inCurrentField).slice(-limit).reverse().map((p: Record<string, any>) => ({ id: p.id, status: p.status, at: p.scheduledAt, text: p.content.slice(0, 80), results: Object.values<Record<string, string>>(p.results || {}).map((r) => ({ status: r.status, error: r.error, url: r.url })) }));
    },
  },
  read_group: {
    desc: "Đọc các bài mới nhất trong một nhóm Facebook (để tìm bài cần tương tác). Trả url, tác giả, nội dung.",
    args: '{"accountId":"acc_..","groupId":"123","limit":10}',
    async run({ accountId, groupId, limit = 10 }: { accountId?: string; groupId?: string; limit?: number }) {
      const account = getDb().accounts.find((x) => x.id === accountId);
      if (!account) throw new Error("không có tài khoản này");
      const posts = await new Promise<Awaited<ReturnType<typeof readGroupFeed>>>((res, rej) => enqueueTask(() => readGroupFeed(account, String(groupId), { limit: Math.min(20, limit), headless: getDb().settings.browserHeadless !== false }).then(res, rej), account.id));
      return posts.map((p) => ({ url: p.url, author: p.author, text: leads.maskPhones(p.text).slice(0, 300) }));
    },
  },
  engage: {
    desc: "Thả cảm xúc và/hoặc bình luận vào các bài (theo link). reaction: like|love|care|haha|wow|sad|angry hoặc rỗng. comments: các mẫu bình luận, hỗ trợ {a|b}.",
    args: '{"urls":["https://facebook.com/..."],"accountIds":["acc_.."],"reaction":"like","comments":["..."]}',
    async run(a, run: Record<string, any>) {
      const n = (a.urls || []).length * (a.accountIds || []).length;
      if (a.comments?.length && (agentSettings().requireApproval || run.readExternal) && !run.approved) return { note: "chưa đăng: đang bật chờ duyệt, người dùng tự đăng bình luận", comments: a.comments, urls: a.urls };
      if (a.comments?.length) guard("comments", n);
      const j = createEngage({ ...a, dryRun: false, confirmLive: true });
      if (a.comments?.length) spend(run, 0, "comments", j.items.length);
      return { jobId: j.id, items: j.items.length, note: "đang chạy ngầm, mỗi lượt cách 20–45 giây" };
    },
  },
  create_campaign: {
    desc: "Tạo chiến dịch tự bình luận định kỳ vào bài mới có từ khoá trong các nhóm.",
    args: '{"name":"..","accountId":"acc_..","groups":[{"id":"123","name":".."}],"keywords":[".."],"comments":[".."],"reaction":"like","intervalMin":60,"dailyLimit":5,"active":true}',
    async run(a) { const c = createCampaign({ ...a, dryRun: false, confirmLive: true, active: false, autoApprove: false }); return { campaignId: c.id, note: "đã tạo, đang tắt — người dùng xem lại rồi bấm Bật" }; },
  },
  list_campaigns: { desc: "Các chiến dịch tự bình luận đang có.", args: "{}", async run() { return listCampaigns().map((c: Record<string, any>) => ({ id: c.id, name: c.name, active: c.active, groups: c.groups.length, keywords: c.keywords })); } },

  /* ─────────── Hộp thư đa kênh: Facebook + Zalo ─────────── */
  list_inbox: {
    desc: "Đọc hộp thư khách hàng trên MỌI kênh (facebook: bình luận; zalo: tin nhắn). Lọc theo kênh/trạng thái. Trả id, kênh, người gửi, nội dung, trạng thái.",
    args: '{"platform":"facebook|zalo|(trống = tất cả)","status":"new|read|replied|ignored|(trống)","limit":20}',
    async run({ platform, status, limit = 20 }: { platform?: string; status?: string; limit?: number } = {}) {
      const r = inbox.listInbox({ platform: platform || undefined, status: status || undefined });
      return {
        unread: r.unread,
        accounts: r.accounts.map((a) => ({ accountId: a.id, platform: a.platform, name: a.label, live: a.live, error: a.error || undefined })),
        items: r.items.slice(0, Math.min(50, limit)).map((m: Record<string, any>) => ({ id: m.id, platform: m.platform, kind: m.kind, author: m.author, text: leads.maskPhones(m.text).slice(0, 400), status: m.status, accountId: m.accountId, at: m.at, suggestion: m.suggestion || undefined })),
      };
    },
  },
  draft_reply: {
    desc: "Để AI soạn câu trả lời cho một tin trong hộp thư (chưa gửi). Sau đó dùng reply_message để gửi.",
    args: '{"itemId":"ib_.."}',
    async run({ itemId }: { itemId?: string } = {}) {
      if (!itemId) throw new Error("thiếu itemId — gọi list_inbox trước");
      const it = await inbox.suggestReply(itemId);
      return { itemId: it.id, suggestion: it.suggestion, author: it.author };
    },
  },
  reply_message: {
    desc: "Gửi câu trả lời vào một tin trong hộp thư (Facebook bình luận hoặc Zalo). Đây là hành động thật, gửi cho khách.",
    args: '{"itemId":"ib_..","text":"nội dung"}',
    async run({ itemId, text }: { itemId?: string; text?: string } = {}, run: Record<string, any> = {}) {
      if (!itemId || !text) throw new Error("cần itemId và text");
      if (getDb().inbox.find((x: { id: string }) => x.id === itemId)?.status === "replied") throw new Error("tin này đã được trả lời");
      if ((agentSettings().requireApproval || run.readExternal) && !run.approved) {
        const draft = getDb().inbox.find((x: { id: string }) => x.id === itemId);
        if (!draft) throw new Error("không tìm thấy tin");
        draft.suggestion = text;
        saveDb();
        return { itemId, status: draft.status, note: "đã lưu nháp trong Hộp thư, chờ người dùng gửi" };
      }
      const it = await inbox.sendReply(itemId, text);   // sendReply tự kiểm và trừ hạn mức
      return { itemId: it.id, status: it.status, platform: it.platform };
    },
  },

  /* ─────────── Săn khách + chăm khách (mọi kênh) ─────────── */
  list_leads: {
    desc: "Danh sách khách tiềm năng đã săn được (từ quét nhóm, radar bình luận, quét trong app). Có nhóm, nội dung bài (số điện thoại bị che, hasPhone cho biết khách có để số).",
    args: '{"status":"new|contacted|won|lost|(trống)","q":"từ khoá","limit":30}',
    async run({ status, q, limit = 30 }: { status?: string; q?: string; limit?: number } = {}) {
      const rows = leads.listLeads({ status: status || undefined, q: q || undefined });
      return rows.slice(0, Math.min(100, limit)).map((l: Record<string, any>) => ({ id: l.id, author: l.author, hasPhone: Boolean(l.phones?.length), text: leads.maskPhones(l.text).slice(0, 250), group: l.group || l.groupName || "", postUrl: l.postUrl, status: l.status, at: l.at }));
    },
  },
  search_groups: {
    desc: "Tìm nhóm Facebook theo từ khoá (mở trình duyệt thật). Kết quả vào mục Săn nhóm & bài — dùng list_group_scans để đọc.",
    args: '{"accountId":"acc_..","q":"từ khoá tìm nhóm"}',
    async run({ accountId, q }: { accountId?: string; q?: string } = {}, run = {}) {
      if (!accountId || !q) throw new Error("cần accountId và q");
      guard("posts", 1);
      const r = marketing.startGroupSearch(accountId, q);
      spend(run, 0, "posts", 1);
      return { jobId: r?.id || null, note: "đang tìm trong trình duyệt, xem list_group_scans sau 1–2 phút" };
    },
  },
  join_groups: {
    desc: "Xin vào các nhóm Facebook (lấy id từ list_group_scans). Bấm nút Tham gia trong trình duyệt thật, cách nhau 40–90 giây, tối đa 10 nhóm/ngày/tài khoản. Nhóm có câu hỏi thành viên sẽ dừng ở trạng thái chờ người trả lời.",
    args: '{"accountId":"acc_..","groups":[{"id":"123","name":".."}]}',
    async run({ accountId, groups }: { accountId?: string; groups?: {id: string; name?: string}[] } = {}) {
      if (!accountId) throw new Error("cần accountId");
      const r = await marketing.joinGroups(accountId, groups ?? []);
      return { ...r, note: "đang xin vào nhóm ngầm, xem trạng thái ở list_group_scans" };
    },
  },
  scan_group_keywords: {
    desc: "Quét bài trong các nhóm đã chọn để tìm bài có từ khoá ý định mua. Chạy trình duyệt thật, mất vài phút.",
    args: '{"accountId":"acc_..","groups":[{"id":"123","name":".."}],"keywords":["cần mua","báo giá"]}',
    async run({ accountId, groups, keywords }: { accountId?: string; groups?: {id: string; name?: string}[]; keywords?: string[] } = {}, run = {}) {
      if (!accountId) throw new Error("cần accountId");
      guard("posts", 1);
      const r = marketing.startKeywordScan(accountId, groups ?? [], keywords);
      spend(run, 0, "posts", 1);
      return { jobId: r?.id || null, note: "đang quét, xem list_group_scans để đọc kết quả" };
    },
  },
  list_group_scans: {
    desc: "Kết quả tìm nhóm / quét bài theo từ khoá: mỗi việc có danh sách bài hoặc nhóm tìm được kèm điểm liên quan.",
    args: '{}',
    async run() {
      return marketing.listGroupScans().slice(0, 20).map((g: Record<string, any>) => ({ id: g.id, kind: g.kind, q: g.q || "", keywords: g.keywords || [], status: g.status, at: g.at, items: (g.items || []).slice(0, 20).map((x: Record<string, any>) => ({ name: x.name || x.title || "", url: x.url || "", score: x.score ?? null, group: x.group || "" })) }));
    },
  },
  draft_outreach: {
    desc: "Soạn tin nhắn chăm khách cho các lead đã có (dùng mẫu spintax hoặc AI). Mặc định KHÔNG gửi — chỉ tạo bản nháp để người duyệt.",
    args: '{"leadIds":[".."],"limit":10,"useAi":false}',
    async run({ leadIds, limit = 10, useAi }: { leadIds?: string[]; limit?: number; useAi?: boolean } = {}) {
      const r = await outreach.draftBatch({ leadIds, limit: Math.min(50, limit), useAi });
      return { created: r.created, skipped: r.skipped, items: (r.items || []).map((i) => ({ id: i.id, leadId: i.leadId, text: leads.maskPhones(i.text).slice(0, 300), status: i.status })) };
    },
  },
  outreach_stats: {
    desc: "Tình hình chăm khách: bao nhiêu nháp/chờ duyệt/đã gửi/thất bại, còn gửi được bao nhiêu hôm nay.",
    args: '{}',
    async run() { return outreach.stats(); },
  },
  send_outreach: {
    desc: "Duyệt và đưa tin chăm khách vào hàng đợi gửi thật (Messenger). Chỉ gửi được tin đã có bản nháp và bật cờ an toàn.",
    args: '{"ids":["dm_.."]}',
    async run({ ids }: { ids?: string[] } = {}, run: Record<string, any> = {}) {
      if (!Array.isArray(ids) || !ids.length) throw new Error("cần danh sách ids");
      if (agentSettings().requireApproval && !run.approved) return { note: "chưa gửi: tin đang là nháp, chờ người dùng duyệt", ids };
      outreach.approve(ids);
      const out: {id: string; queued: boolean; taskId?: string | null; status?: string; error?: string}[] = [];
      for (const idm of ids.slice(0, 20)) {
        guard("comments", 1);
        try {
          const r = await outreach.queueSend(idm, {});
          spend(run, 0, "comments", 1);
          out.push({ id: idm, queued: true, taskId: r.task?.id || null, status: r.item?.status || null });
        } catch (caught) {
          const err = asError(caught);
          // Một tin lỗi không được làm hỏng cả lượt — ghi lại rồi đi tiếp.
          out.push({ id: idm, queued: false, error: err.message });
        }
      }
      return out;
    },
  },

  /* ─────────── Công cụ marketing group + sức khoẻ tài khoản ─────────── */
  list_radars: { desc: "Các radar theo dõi bình luận trong nhóm (AI lọc người thật sự muốn mua).", args: "{}", async run() { return marketing.listRadars().map((r: Record<string, any>) => ({ id: r.id, name: r.name, postUrl: r.postUrl, accountId: r.accountId, minScore: r.minScore, active: r.active })); } },
  run_radar: { desc: "Chạy ngay một radar: đọc bình luận mới, chấm điểm bằng AI, thêm khách tiềm năng và soạn câu trả lời.", args: '{"id":"rdr_.."}', async run({ id: rid }: { id?: string } = {}) { if (!rid) throw new Error("cần id"); return marketing.runRadarNow(rid); } },
  account_health: {
    desc: "Sức khoẻ mọi tài khoản trên mọi kênh: còn sống không, bị chặn đến bao giờ, đã làm bao nhiêu thao tác trong 24h so với hạn mức, còn thiếu cookie gì.",
    args: '{}',
    async run() {
      const d = getDb();
      const g = await import("../accounts/guard.js");
      const caps = g.caps();
      return d.accounts.map((a) => {
        const last24 = (d.actionLog || []).filter((x: { accountId: string; at: string }) => x.accountId === a.id && Date.now() - Date.parse(x.at) < 86400000).length;
        const need = a.platform === "zalo" ? ["zpw_sek"] : a.platform === "facebook" ? ["c_user", "xs"] : [];
        return {
          accountId: a.id,
          platform: a.platform,
          name: a.label,
          blockedUntil: a.blockedUntil || null,
          last24h: last24,
          dailyCap: caps.daily,
          hourlyCap: caps.hourly,
          missingCookies: need.filter((c) => !a.cookies?.[c]),
          profile: a.pagesCache?.profile?.name || null,
        };
      });
    },
  },
  // ── TikTok: kênh thứ ba, có op chạy được từ server và op cần Chrome ──
  tiktok_ops: {
    desc: "Liệt kê 24 thao tác TikTok: cái nào chạy được ngay từ server (đọc hồ sơ, số liệu, chi tiết video) và cái nào bắt buộc phải qua Chrome đang đăng nhập (đăng video, thả tim, theo dõi, nhắn tin). Gọi trước khi làm bất cứ việc TikTok nào.",
    args: '{"only":"all|runnable|browser"}',
    async run({ only = "all" }: { only?: string } = {}) {
      // Đọc qua getOp() của ops.js — nơi tính referenceOnly/captureNeeded.
      // Đọc thẳng tiktok.OPERATIONS thì cờ đó không có và op nào cũng "runnable"
      // (đã từng sai: 24/24, trong khi thực tế chỉ 7 op gọi được từ server).
      const { getOp } = await import("../platforms/ops.js");
      const d = getDb();
      const list = tiktok.OPERATION_IDS.map((oid) => {
        const o = getOp("tiktok", oid, { customOps: d.customOps }) || {};
        return {
          opId: oid,
          label: o.label || "",
          category: o.category || "",
          runnable: !o.referenceOnly && !o.captureNeeded,
          transport: o.transport || "http",
          reason: o.referenceReason || "",
        };
      });
      const runnable = list.filter((o) => o.runnable);
      const browser = list.filter((o) => !o.runnable);
      const pick = only === "runnable" ? runnable : only === "browser" ? browser : list;
      return {
        total: list.length,
        runnableCount: runnable.length,
        browserCount: browser.length,
        note: "op 'browser' phải chạy trong trình duyệt của app bằng tài khoản TikTok đã đăng nhập; gọi sai sẽ báo lỗi chứ không âm thầm thất bại.",
        ops: pick,
      };
    },
  },
  tiktok_check: {
    desc: "Kiểm tra một tài khoản TikTok còn đăng nhập được không (đọc passport account/info). Dùng trước khi lên kế hoạch đăng bài để không tốn công vô ích.",
    args: '{"accountId":"tiktok:..."}',
    async run({ accountId }: { accountId?: string } = {}) {
      const id = accountId || firstAccountOf("tiktok");
      if (!id) throw new Error("không có tài khoản TikTok nào trong app");
      const rec = await runOpLocked({ accountId: id, opId: "account.check", params: {}, source: "agent" });
      const body = bodyOf(rec);
      const alive = rec.ok ? tiktok.isValidSession(body) : false;
      return {
        accountId: id,
        ok: rec.ok,
        alive,
        userId: body ? userIdOf(body) : null,
        message: rec.ok
          ? (alive ? "Phiên còn sống, đăng nhập được." : "Gọi được nhưng KHÔNG thấy user_id — nhiều khả năng đã hết phiên, cần đăng nhập lại.")
          : rec.error,
      };
    },
  },
  tiktok_profile: {
    desc: "Đọc hồ sơ công khai một kênh TikTok (tên, số người theo dõi, tổng tim, số video) từ trang @handle. Không cần chữ ký, chạy được từ server. Dùng để nghiên cứu đối thủ.",
    args: '{"handle":"@ten","accountId":"(tuỳ chọn) tiktok:..."}',
    async run({ handle, accountId }: { handle?: string; accountId?: string } = {}) {
      if (!handle) throw new Error("thiếu handle (ví dụ @tiktok)");
      const h = tiktok.normHandle(handle);
      const id = accountId || firstAccountOf("tiktok");
      if (!id) throw new Error("cần ít nhất một tài khoản TikTok trong app để chạy");
      const rec = await runOpLocked({ accountId: id, opId: "account.profile", params: { handle: h }, source: "agent" });
      if (!rec.ok) return { handle: "@" + h, ok: false, error: rec.error, status: rec.status };
      // Thân là HTML trang hồ sơ → bóc bằng parseProfileHtml của src/platforms/tiktok.js.
      const parsed = tiktok.parseProfileHtml(bodyOf(rec));
      return {
        handle: "@" + h,
        ok: !!parsed.ok,
        url: tiktok.profileUrl(h),
        profile: parsed.ok ? parsed : null,
        error: parsed.ok ? null : parsed.reason || "Không bóc được hồ sơ từ HTML (có thể TikTok trả trang xác minh).",
      };
    },
  },
  tiktok_video: {
    desc: "Đọc chi tiết một video TikTok công khai (mô tả, số tim, số bình luận, tác giả) từ link hoặc id. Chạy được từ server, không cần chữ ký.",
    args: '{"username":"@ten","videoId":"7123...","accountId":"(tuỳ chọn)"}',
    async run({ username, videoId, accountId }: { username?: string; videoId?: string; accountId?: string } = {}) {
      if (!username || !videoId) throw new Error("cần username và videoId");
      const u = tiktok.normHandle(username);
      const id = accountId || firstAccountOf("tiktok");
      if (!id) throw new Error("cần ít nhất một tài khoản TikTok trong app để chạy");
      const rec = await runOpLocked({ accountId: id, opId: "video.detail", params: { username: u, videoId }, source: "agent" });
      if (!rec.ok) return { ok: false, error: rec.error, status: rec.status, url: tiktok.videoUrl(u, videoId) };
      return { ok: true, url: tiktok.videoUrl(u, videoId), video: jsonOf(rec) ?? bodyOf(rec).slice(0, 2000) };
    },
  },
  tiktok_oembed: {
    desc: "Lấy thông tin công khai của một video TikTok qua oembed (không cần cookie, không cần tài khoản). Dùng để xác nhận link còn sống trước khi đăng lại.",
    args: '{"url":"https://www.tiktok.com/@ten/video/7123..."}',
    async run({ url }: { url?: string } = {}, _run = {}) {
      if (!url) throw new Error("thiếu url video");
      const accounts = getDb().accounts.filter((a) => a.platform === "tiktok");
      // oembed không cần cookie, nhưng runOp cần account để ghi lịch sử.
      const tmp = accounts[0];
      if (!tmp) {
        const r = await http.get("https://www.tiktok.com/oembed", { params: { url }, timeout: 20_000 });
        if (r.status >= 400) throw new Error(`oembed lỗi ${r.status}`);
        return { ok: true, source: "gọi trực tiếp (chưa có tài khoản TikTok)", data: r.data };
      }
      const rec = await runOpLocked({ accountId: tmp.id, opId: "video.oembed", params: { url }, source: "agent" });
      return { ok: rec.ok, error: rec.error || null, data: jsonOf(rec) ?? bodyOf(rec).slice(0, 2000) };
    },
  },
};

/** Tài khoản đầu tiên của một kênh — tiện cho tool chỉ cần "một cái để chạy". */
function firstAccountOf(platform: string) {
  return (getDb().accounts || []).find((a) => a.platform === platform)?.id || null;
}

/**
 * Thân phản hồi của runOp: `rec.response.body` là CHUỖI (đã cắt 50k).
 * Trước đây các tool đọc rec.body/rec.data nên luôn nhận {} — sai im lặng.
 */
function bodyOf(rec: Record<string, any>) {
  return rec?.response?.body ?? "";
}

/** Thân phản hồi đã parse JSON, hoặc null nếu không phải JSON. */
function jsonOf(rec: Record<string, any>) {
  try { return JSON.parse(bodyOf(rec)); } catch { return null; }
}

/** Bóc user_id từ phản hồi passport của TikTok (có thể là chuỗi JSON gốc). */
function userIdOf(body: string | Record<string, any>) {
  try {
    if (typeof body === "string") return JSON.parse(body)?.data?.user_id ?? null;
    return body?.data?.user_id ?? body?.user_id ?? null;
  } catch { return null; }
}

// Các công cụ đưa chữ do người lạ viết vào lượt chạy: từ đó bài đăng và tương tác phải qua người duyệt.
for (const name of ["read_group", "list_inbox", "draft_reply", "list_leads", "list_group_scans", "draft_outreach", "run_radar", "tiktok_profile", "tiktok_video", "tiktok_oembed"]) {
  const { run } = TOOLS[name];
  TOOLS[name].run = (args, state) => { state.readExternal = true; return run(args, state); };
}
