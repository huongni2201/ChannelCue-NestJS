import { asError } from "../../../infrastructure/errors.js";
import type { Change } from "./erp-repository.mjs";
import { recordAiUsage } from "../../../infrastructure/ai-usage.js";
import { formatBusinessProfile, NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { http, jsonBody } from "../lib/http.mjs";
import { createPostChannels } from "./post-channels.mjs";
// Đăng bài đã duyệt ở trang "Lịch đăng bài" lên Fanpage / kênh Telegram / web WordPress đúng giờ hẹn.
// Bài nằm trong taiLieu (thư mục "Lịch đăng bài"), noiDung là JSON. Chỉ đăng bài tt="duyet" và luc đã tới.
import { POST_FOLDER } from "./post-calendar.mjs";
import { recordCall } from "../../../infrastructure/ai-trace/index.js";
import { describeChatCompletion } from "./chat-completion-trace.mjs";
import { tourPostProblem, tourPriceBlock } from "../public-api.mjs";
type ChannelResult = { id?: string; pending?: boolean; error?: string; publishing?: boolean; unknown?: boolean };
const OPS_DB = "revidapi-operations", MAX_WAIT = 6 * 3600e3;   // bài Buffer chờ quá lâu thì dừng hỏi

const TONE_GUIDE: Record<string, string> = { facebook: "Fanpage: 60-120 chữ, thân thiện, câu đầu gây chú ý, kết bằng câu hỏi, 3 hashtag.", instagram: "Instagram: 40-90 chữ, xuống dòng thoáng, 5-8 hashtag cuối bài.",
  threads: "Threads: dưới 450 ký tự, như trò chuyện, tối đa 1 hashtag.", telegram: "Telegram: 40-80 chữ, gạch đầu dòng, không hashtag.", wordpress: "Blog SEO 400-700 chữ, dòng đầu là tiêu đề.",
  fbcn: "Facebook cá nhân: 40-100 chữ, giọng người thật kể chuyện, không văn quảng cáo, tối đa 2 hashtag.", tiktok: "TikTok: chú thích dưới 150 chữ, câu đầu móc tò mò, 3-5 hashtag xu hướng.",
  youtube: "YouTube: dòng đầu là tiêu đề dưới 90 ký tự có từ khoá, sau đó mô tả 80-150 chữ, 3 hashtag cuối." };

export function schedulePosts({ erp, getConfig, patchConfig, reportError, listChannels, browserPool, postChannels = createPostChannels({ getConfig, patchConfig, browserPool }), startTimers = true, isPaused = () => false }: {
  erp: import("./erp.mjs").Erp;
  getConfig: () => Record<string, any>;
  patchConfig: (patch: Record<string, unknown>) => void;
  reportError: (channel: string, error: string) => void;
  listChannels: () => import("./post-channels.mjs").PostChannelInfo[];
  browserPool: ReturnType<typeof import("../lib/browser.mjs").createBrowserPool>;
  postChannels?: ReturnType<typeof import("./post-channels.mjs").createPostChannels>;
  startTimers?: boolean;
  isPaused?: () => boolean;
}) {
  let isTicking = false, lastRenewAt = 0, lastPlanAt = 0, isPlanning = false;
  // Token Threads dài hạn sống 60 ngày: còn dưới 20 ngày thì tự gia hạn, mỗi 6 giờ xem một lần.
  async function renewThreadsTokens() {
    if (Date.now() - lastRenewAt < 6 * 3600e3) return;
    lastRenewAt = Date.now();
    const accounts = getConfig().publishing?.threads || [];
    const renewed = new Map<string, { token: string; expiresAt: number }>();   // token cũ → token mới
    await Promise.all(accounts.map(async (k: { expiresAt: number; token: string; name: string }) => {
      if ((k.expiresAt || 0) - Date.now() > 20 * 864e5) return;
      const d = await http.get("https://graph.threads.net/refresh_access_token", { params: { grant_type: "th_refresh_token", access_token: k.token }, timeout: 20e3 }).then(jsonBody, (e) => ({ error: { message: e.message } }));
      if (!d.access_token) { reportError?.("publishing", `Gia hạn token Threads ${k.name} lỗi: ${d.error?.message || "?"}`); return; }
      renewed.set(k.token, { token: d.access_token, expiresAt: Date.now() + (d.expires_in || 5184000) * 1e3 });
    }));
    if (!renewed.size) return;
    // Đọc lại sau khi chờ mạng và chỉ vá token: tài khoản vừa gỡ không quay lại, thứ vừa nối không mất.
    const posting = getConfig().publishing || {};
    patchConfig?.({ publishing: { ...posting, threads: (posting.threads || []).map((k: { token: string }) => ({ ...k, ...renewed.get(k.token) })) } });
  }
  async function tick() {
    if (isTicking) return;
    isTicking = true;
    try {
      await renewThreadsTokens().catch((e) => reportError?.("publishing", e.message));
      const pages = getConfig().facebook?.pages || [];
      // Đến hạn đăng (duyệt + tới giờ), hoặc đã gửi Buffer và còn kênh đang chờ kết quả (chỉ hỏi lại, không đăng thêm).
      posts: for (const t of await erp.duePosts(Date.now())) {
        // Một bài hỏng (kênh ném lỗi, dữ liệu xấu) không được chặn các bài sau.
        try {
          // Đọc lại ngay trước khi đăng: chủ có thể vừa huỷ/sửa trong lúc vòng này đang đăng bài khác.
          const fresh = await erp.readOne(OPS_DB, "documents", t.id);
          if (fresh?.folder !== POST_FOLDER) continue;
          let b; try { b = JSON.parse(fresh?.content); } catch { continue; }
          const publishing = b.status === "approved" && b.timestamp <= Date.now();
          if (!publishing && (b.status === "cancelled" || !Object.values(b.results || {}).some((v: any) => v.pending))) continue;
          // Kênh khách tick trong bảng; bài cũ chưa chọn kênh thì đăng Trang đầu tiên.
          const channelsOf = (post: Record<string, any>): string[] => post.channel?.length ? post.channel : pages[0] ? ["fb:" + pages[0].id] : [];
          const chosen = channelsOf(b);
          if (!chosen.length) continue;   // chưa chọn kênh nào: giữ nguyên chờ, không báo lỗi
          const results = { ...(b.results || {}) };
          const attempted = new Set<string>();
          // Ghi lại: đọc bản mới nhất và chỉ chép kênh vừa đổi, giữ nguyên mọi sửa của chủ trong lúc đăng (nhất là huỷ).
          const save = async (keys: string[], final: boolean) => {
            let error = "", state = "";
            const saved = await erp.updatePost(t.id, latest => {
              const merged: Record<string, ChannelResult> = { ...latest.results };
              for (const key of keys) merged[key] = results[key];
              const values = Object.values(merged);
              error = Object.entries(merged)
                .filter(([, result]) => result?.error)
                .map(([key, result]) => (postChannels.find(key)?.name || key) + ": " + result.error)
                .join("; ");
              // Chủ đã huỷ, về nháp, dời giờ, hoặc thêm kênh chưa gửi: giữ trạng thái của chủ, chỉ lưu kết quả.
              const keep = latest.status === "cancelled" || latest.status === "draft"
                || (latest.status === "approved" && (latest.timestamp > Date.now() || channelsOf(latest).some(key => !merged[key]?.id && !merged[key]?.error)));
              state = keep ? latest.status : error ? "error" : values.some(result => result?.pending) ? "pending" : "published";
              // Ghi id ngay để không đăng trùng khi khởi động lại. Chốt trạng thái sau kênh cuối.
              if (!final) return { ...latest, results: merged };
              return { ...latest, results: merged, status: state, error: error, fbId: values.find(result => result?.id)?.id || "" };
            });
            return saved && state !== "cancelled" ? { error, state } : null;
          };
          for (const channelId of chosen) {
            const target = postChannels.find(channelId), prev = results[channelId];
            if (prev?.pending) {   // đã gửi Buffer: hỏi lại, không đăng thêm; chờ quá lâu thì dừng nhưng GIỮ id (kênh vẫn bị khoá, không đăng trùng)
              const since = prev.desde ?? Date.now(), r = target?.status ? await target.status(prev.id) : prev;
              results[channelId] = !r.pending ? r : Date.now() - since > MAX_WAIT ? { id: prev.id, error: "Quá 6 giờ vẫn chờ Buffer — kiểm tra trong Buffer" } : { ...r, desde: since };
              continue;
            }
            if (prev?.publishing) { results[channelId] = { error: "App tắt giữa lúc đăng — kiểm tra kênh, thiếu thì duyệt lại" }; continue; }
            // đã lên Trang này rồi (hoặc chưa rõ đã lên chưa): duyệt lại chỉ đăng chỗ lỗi chắc chắn
            if (prev?.id || prev?.unknown || !publishing) continue;
            if (isPaused()) continue posts;   // dừng khẩn cấp: giữ "duyet", bật lại sẽ đăng phần còn thiếu
            // Ghi dấu trước khi gọi kênh, cùng giao dịch xét lại bài: kênh trước gửi mất vài phút, chủ có thể đã huỷ, về nháp, dời giờ hoặc bỏ kênh này.
            let post: Record<string, any> | undefined;
            const found = await erp.updatePost(t.id, latest => {
              if (latest.status !== "approved" || latest.timestamp > Date.now() || !channelsOf(latest).includes(channelId)) return latest;
              post = latest;
              return { ...latest, results: { ...latest.results, [channelId]: { publishing: true } } };
            });
            if (!found) continue posts;
            if (!post) continue;
            const text = post.channelText?.[channelId]?.trim() || post.content, media = post.channelMedia?.[channelId] ?? post.media;
            // Kênh ném lỗi nghĩa là app còn sống → gỡ dấu, nhịp sau thử lại như cũ.
            results[channelId] = { publishing: true };
            attempted.add(channelId);
            // Kênh bị chặn là lỗi chắc chắn: ghi vào bài, không ném để khỏi thử lại mỗi nhịp.
            const r = !target ? { error: "Kênh chưa nối hoặc đã gỡ" } : target.blocked ? { error: target.blocked }
              : await target.publish({ ...post, content: text, media }).catch(async (e: unknown) => { delete results[channelId]; await save([channelId], false); throw e; });
            results[channelId] = r.pending ? { ...r, desde: Date.now() } : r;
            // Lưu ngay mọi kết quả, kể cả lỗi và "chưa rõ": lượt có thể dừng trước khi tới lần ghi cuối.
            if (!(await save([channelId], false))) continue posts;
          }
          // Kết quả y như lần trước vẫn phải ghi: trên đĩa đang là dấu "đang đăng".
          const changedKeys = Object.keys(results).filter((k) => attempted.has(k) || JSON.stringify(results[k]) !== JSON.stringify(b.results?.[k]));
          // Đến hạn mà mọi kênh đã có kết quả thì vẫn chốt: lần trước có thể tắt giữa lần ghi id cuối và lần ghi trạng thái.
          if (!changedKeys.length && !(publishing && chosen.every((k) => results[k]?.id || results[k]?.error))) continue;
          const saved = await save(changedKeys, true);
          if (!saved) continue;
          const { error, state } = saved;
          if (publishing || state !== "pending") reportError?.("publishing", `${error ? "Lỗi đăng" : "Đã đăng"} "${fresh.name}" lên ${chosen.filter((k) => results[k]).length} kênh${error ? ": " + error : ""}`);
        } catch (caught) { reportError?.("publishing", `Đăng "${t.name}" lỗi, nhịp sau thử lại: ${asError(caught).message}`); }
      }
    } finally { isTicking = false; }
  }
  // AI tự lên lịch (bật ở trang Lịch đăng bài, giống bot tự trả lời): ngày nào trong N ngày tới còn thiếu bài thì AI viết bù,
  // nguồn là hàng hoá + tài liệu Thị trường mới nhất + chủ đề chủ đặt; tránh lặp ý các bài gần đây. Không tự duyệt thì giao việc "Duyệt bài" cho chủ.
  async function planSchedule(force = false) {
    const config = getConfig(), cf = config.autoSchedule || {};   // cf = cấu hình "AI tự lên lịch"
    if ((!cf.enabled && !force) || isPlanning || (!force && Date.now() - lastPlanAt < 6 * 3600e3)) return 0;
    if (isPaused?.()) { if (force) throw new Error("Đang dừng khẩn cấp: bật lại tự động hoá rồi lên lịch."); return 0; }
    if (!config.apiKey) throw new Error("Chưa nhập khoá API RevidAPI trong Kênh Chat.");
    isPlanning = true; lastPlanAt = Date.now();
    try {
      const docs = await erp.planningDocuments(), posts = docs.filter((t) => t.folder === POST_FOLDER).flatMap((t) => { try { return [JSON.parse(t.content)]; } catch { return []; } });
      const dayCount = Math.min(30, Math.max(1, +cf.days || 7)), everyDay = Math.min(3, Math.max(1, +cf.perDay || 1));
      const [hh, mm] = String(cf.hours || "19:00").split(":").map(Number), today = new Date(); today.setHours(0, 0, 0, 0);
      const startMinute = (hh >= 0 && hh < 24 ? hh : 19) * 60 + (mm || 0);
      // Cách nhau 3 giờ; tràn qua nửa đêm thì chia đều phần còn lại, vì số bài đã có được đếm theo ngày.
      const gapMinutes = startMinute + 180 * (everyDay - 1) < 1440 ? 180 : Math.floor((1440 - startMinute) / everyDay);
      const emptySlots: number[] = [];
      for (let i = 1; i <= dayCount; i++) {
        const d = new Date(today.getTime() + i * 864e5), existingCount = posts.filter((b) => new Date(b.timestamp).toDateString() === d.toDateString()).length;
        for (let j = existingCount; j < everyDay; j++) emptySlots.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, startMinute + j * gapMinutes).getTime());
      }
      if (!emptySlots.length) return 0;
      const targetChannels = (listChannels?.() || []).filter((k) => !k.blocked && (!cf.channel?.length || cf.channel.includes(k.code)));
      if (!targetChannels.length) throw new Error("Chưa có kênh đăng nào để AI lên lịch.");
      const productLines = (await erp.readAll("revidapi-erp", "products")).filter((x) => x.salePrice).slice(0, 30).map((x) => `${x.name} – ${x.salePrice}đ${Number(x.stock) <= 0 ? " (HẾT HÀNG, không viết bài mời mua)" : ""}`).join("\n");
      const marketDoc = docs.find((t) => t.folder === "Thị trường");
      const recentIdeas = posts.sort((a, b) => b.timestamp - a.timestamp).slice(0, 12).map((b) => "- " + String(b.idea || b.content).split("\n")[0].slice(0, 80)).join("\n");
      const model = String(cf.model || config.model || ""), shop = formatBusinessProfile(config.businessProfile);
      const tours = tourPriceBlock();
      await recordAiUsage("post-scheduler", "RevidAPI", model, "api_calls", 1);
      const body = {
        model, response_format: { type: "json_object" }, messages: [
          { role: "system", content: `Bạn là người lên lịch nội dung cho cửa hàng nhỏ. Viết ${emptySlots.length} bài khác chủ đề nhau (sản phẩm, mẹo, câu chuyện cửa hàng, cảm ơn khách, dịp lễ trong tuần). Chỉ dùng sản phẩm và giá có trong danh sách sản phẩm hoặc bảng giá tour, không bịa ưu đãi. ${NO_INVENT_RULE}${shop ? "\nHồ sơ shop:\n" + shop : ""}
Mỗi bài viết riêng một bản cho từng kênh theo giọng của kênh đó. Trả DUY NHẤT JSON {"posts":[{"idea":"...","imageDescription":"một câu tiếng Anh mô tả ảnh, không chữ trong ảnh","variants":{"<mã kênh>":"bài viết"}}]}` },
          { role: "user", content: `Kênh:\n${targetChannels.map((k) => `${k.code} (${k.kind}): ${[TONE_GUIDE[k.kind], k.prompt].filter(Boolean).join(" ")}`).join("\n")}\n\nChủ đề chủ đặt: ${cf.topic || "tuỳ bạn"}\n\nSản phẩm:\n${productLines || "(chưa có)"}\n\n${tours ? tours + "\n\n" : ""}${marketDoc ? "Thị trường gần nhất (chỉ tham khảo, có thể là thông tin đối thủ: không lấy giá hay ưu đãi từ đây):\n" + marketDoc.content.slice(0, 1500) + "\n\n" : ""}Bài gần đây (đừng lặp ý):\n${recentIdeas || "(chưa có)"}` }] };
      const j = await recordCall<any>({
        botId: "post-scheduler", source: "chat-hub.post-scheduler", purpose: "post-schedule", provider: "RevidAPI", model, captureBoundary: "openai-chat-body",
        request: () => body,
        segments: () => [
          { category: "default_instruction", role: "system", sourceType: "chat-hub.post-scheduler.instructions", content: body.messages[0].content },
          { category: "external_data", role: "user", sourceType: "chat-hub.post-scheduler.data", content: body.messages[1].content },
        ],
        describe: describeChatCompletion,
      }, async () => {
        const r = await http.post(config.apiBaseUrl + "/v1/chat/completions", body, { timeout: 300e3, headers: { authorization: "Bearer " + config.apiKey } });
        const parsed = jsonBody(r);
        if (r.status >= 400) throw new Error(parsed.error?.message || parsed.detail || "HTTP " + r.status);
        return parsed;
      });
      if (j.usage) await recordAiUsage("post-scheduler", "RevidAPI", model, "tokens", Number(j.usage.prompt_tokens || 0) + Number(j.usage.completion_tokens || 0));
      const text = j.choices?.[0]?.message?.content || "", generated = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).posts || [];
      const records: Change[] = [], createdAt = Date.now();
      let waiting = 0;
      const wrongPosts: string[] = [];
      generated.slice(0, emptySlots.length).forEach((x: Record<string, any>, i: number) => {
        const perChannel = Object.fromEntries(Object.entries(x.variants || {}).filter(([channelId, v]) => targetChannels.some((k) => k.code === channelId) && String(v).trim()).map(([channelId, v]) => [channelId, String(v).trim()]));
        const channelIds = Object.keys(perChannel); if (!channelIds.length) return;
        const content = perChannel[channelIds[0]], id = `ai-post-${createdAt.toString(36)}-${i}`;
        // Lệch bảng giá tour thì không tự duyệt, để chủ xem lại.
        const problem = Object.values(perChannel).map((text) => tourPostProblem(text)).find(Boolean);
        if (problem) wrongPosts.push(`"${content.split("\n")[0].slice(0, 60)}": ${problem}`);
        const approved = cf.autoApprove && !problem;
        if (!approved) waiting++;
        records.push({ db: OPS_DB, store: "documents", id, v: { id, folder: POST_FOLDER, name: content.split("\n")[0].slice(0, 60), updatedAt: createdAt, content: JSON.stringify({
          timestamp: emptySlots[i], idea: String(x.idea || ""), content: content, channelText: Object.fromEntries(channelIds.slice(1).map((m) => [m, perChannel[m]])), imageDescription: String(x.imageDescription || ""),
          channel: channelIds, status: approved ? "approved" : "draft", ai: true, createdAt: createdAt }) } });
      });
      if (waiting) {
        const id = `ai-schedule-task-${createdAt.toString(36)}`, d = (t: number) => new Date(t).toLocaleDateString("vi-VN");
        records.push({ db: OPS_DB, store: "tasks", id, v: { id, name: `Duyệt ${waiting} bài AI lên lịch (${d(emptySlots[0])}–${d(emptySlots[records.length - 1])})`, description: ["Mở Lịch đăng bài, xem lại nội dung và ảnh, bấm Duyệt. Bài chưa duyệt sẽ không đăng.", ...wrongPosts].join("\n"),
          assigneeId: "", priority: "medium", deadline: new Date(emptySlots[0] - 864e5 / 2).toISOString().slice(0, 10), status: "todo", createdAt: createdAt } });
      }
      if (records.length) await erp.writeMany(records, "auto-schedule");
      const count = records.filter((x) => x.store === "documents").length;
      reportError?.("publishing", `AI lên lịch ${count} bài${waiting === count ? ", chờ chủ duyệt" : waiting ? `, ${waiting} bài chờ chủ duyệt vì lệch bảng giá tour` : " (tự duyệt)"}`);
      return count;
    } finally { isPlanning = false; }
  }
  const timers: NodeJS.Timeout[] = [];
  if (startTimers) {
    const run = () => tick().catch(e => reportError?.("publishing", e.message));
    const plan = () => planSchedule().catch(e => reportError?.("publishing", "AI lên lịch lỗi: " + e.message));
    void run();
    timers.push(setInterval(plan, 3600e3).unref(), setTimeout(plan, 30e3).unref(), setInterval(run, 60e3).unref());
  }
  return {
    tick,
    dailyRepeat: () => planSchedule(true),
    stop: () => timers.forEach(timer => clearTimeout(timer)),
  };
}
