import { normalizeHours } from "../../domain/reply-rules.mjs";
import { Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import { keepIfMasked, isRecord, mergeConfigChange } from "../../config.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";
import { normalizeDripRules } from "../../domain/drip.mjs";
import { parseProfileChange } from "../../domain/business-profile.mjs";
import { readProfileForm, writeBusinessProfile } from "../../public-api.mjs";

const MAX_DRIP_RULES = 20;

@ChatHubController()
export class SettingsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/config")
  @Access("public")
  @RawHandler()
  async postApiConfig(ctx: RequestContext) {
    const { config, patchConfig, zaloOA, facebookPage } = this.svc;

    const input = await ctx.readJson(2e5);
    const previousZaloOA = { ...config.get().zaloOA };
    const cur = config.get();
    const m = mergeConfigChange(cur, input);
    if (!m) return ctx.json(400, { error: "Cài đặt gửi lên sai kiểu dữ liệu." });
    const activeHours = normalizeHours(m.activeHours);
    if (activeHours === null) return ctx.json(400, { error: "Giờ hoạt động chưa đúng. Nhập dạng 08:00-22:00, để trống nếu chạy cả ngày." });
    // Token đang che thuộc về Page ID cũ: đổi ID thì phải dán lại, không được lưu rỗng.
    const lostToken = (m.facebook?.pages || []).find((t: { id?: string; token?: string }) => String(t.token || "").includes("••") && !cur.facebook.pages.some((c: { id: string }) => c.id === String(t.id || "").trim()));
    if (lostToken) return ctx.json(400, { error: `Trang ${lostToken.id}: Page ID đã đổi, hãy dán lại Page access token.` });
    let woocommerce = cur.woocommerce;
    if (m.woocommerce) {
      // Khoá REST đi bằng Basic auth nên chỉ nhận https.
      const typed = String(m.woocommerce.url || "").trim();
      const url = typed && URL.parse(/^[a-z]+:\/\//i.test(typed) ? typed : "https://" + typed);
      if (url === null || (url && url.protocol !== "https:")) return ctx.json(400, { error: "Địa chỉ cửa hàng phải là dạng https://…" });
      woocommerce = { ...cur.woocommerce, url: url ? (url.origin + url.pathname).replace(/\/+$/, "") : "",
        consumerKey: String(keepIfMasked(m.woocommerce.consumerKey, cur.woocommerce.consumerKey) || "").trim(),
        consumerSecret: String(keepIfMasked(m.woocommerce.consumerSecret, cur.woocommerce.consumerSecret) || "").trim() };
    }
    patchConfig({
      woocommerce,
      enabled: !!m.enabled, model: String(m.model || cur.model), fallbackModel: String(m.fallbackModel ?? cur.fallbackModel ?? ""),
      timeoutSeconds: Math.min(90, Math.max(8, Number(m.timeoutSeconds) || 12)), maxOutputTokens: Math.min(2000, Math.max(600, Number(m.maxOutputTokens) || 800)),
      persona: String(m.persona || "").slice(0, 3000), activeHours, afterHoursReply: String(m.afterHoursReply || "").slice(0, 500),
      onErrorReply: String(m.onErrorReply || "").slice(0, 500), apiKey: keepIfMasked(m.apiKey, cur.apiKey) || cur.apiKey,
      askOwnerWhenUnsure: !!m.askOwnerWhenUnsure, waitingReply: String(m.waitingReply ?? cur.waitingReply ?? "").slice(0, 500),
      ...(m.unlinkOwner ? { ownerChannel: null } : {}),
      quickReplies: (m.quickReplies || []).slice(0, 100).map((q: { when: string; reply: string }) => ({ when: String(q.when || ""), reply: String(q.reply || "").slice(0, 2000) })),
      ignoreList: (m.ignoreList || []).map(String).slice(0, 500),
      zalo: { replyInGroups: !!m.zalo?.replyInGroups, mentionName: String(m.zalo?.mentionName || "") },
      telegram: { replyInGroups: !!m.telegram?.replyInGroups, mentionName: String(m.telegram?.mentionName || ""), token: keepIfMasked(m.telegram?.token, cur.telegram.token) || "" },
      web: { name: String(m.web?.name ?? cur.web?.name ?? "").slice(0, 60), color: /^#[0-9a-f]{6}$/i.test(m.web?.color || "") ? m.web.color : (cur.web?.color || "#238636"), greeting: String(m.web?.greeting ?? cur.web?.greeting ?? "").slice(0, 300) },
      zaloOA: { ...cur.zaloOA, appId: String(m.zaloOA?.appId || ""), secretKey: keepIfMasked(m.zaloOA?.secretKey, cur.zaloOA.secretKey) || "",
                oaSecretKey: keepIfMasked(m.zaloOA?.oaSecretKey, cur.zaloOA.oaSecretKey) || "",
                refreshToken: keepIfMasked(m.zaloOA?.refreshToken, cur.zaloOA.refreshToken) || "",
                accessToken: m.zaloOA?.accessToken === undefined ? cur.zaloOA.accessToken || "" : keepIfMasked(m.zaloOA.accessToken, cur.zaloOA.accessToken) || "",
                verifyFileName: String(m.zaloOA?.verifyFileName ?? cur.zaloOA.verifyFileName ?? "").trim().slice(0, 100),
                verifyContent: String(m.zaloOA?.verifyContent ?? cur.zaloOA.verifyContent ?? "").trim().slice(0, 4000) },
      // Giữ appId và Instagram đã nối ở Lịch đăng bài — form quản trị không biết các trường đó.
      facebook: { verifyToken: cur.facebook.verifyToken, appId: cur.facebook.appId, appSecret: keepIfMasked(m.facebook?.appSecret, cur.facebook.appSecret) || "",
                  pages: (m.facebook?.pages || []).map((t: { id: string; name?: string; token?: string }) => { const old = cur.facebook.pages.find((c: { id: string }) => c.id === String(t.id || "").trim()) || {};
                    return { ...old, id: String(t.id || "").trim(), name: String(t.name ?? old.name ?? ""), token: keepIfMasked(t.token ?? old.token, old.token) || "" }; }).filter((t: { id: string }) => t.id) },
    });
    // Đổi App ID / Secret key / Refresh token thì lấy token mới ngay, báo lỗi lên panel luôn
    // (trước đây giữ access token cũ, lỗi chỉ lộ ra khi khách nhắn mà bot im).
    const zaloOAChanged = ["appId", "secretKey", "refreshToken"].some((k) => (config.get().zaloOA[k] || "") !== (previousZaloOA[k] || ""));
    if (config.get().zaloOA.refreshToken && (zaloOAChanged || !config.get().zaloOA.accessToken)) {
      if (zaloOAChanged) patchConfig({ zaloOA: { ...config.get().zaloOA, accessToken: "" } });
      await zaloOA.refreshToken().catch((e) => { zaloOA.tokenError = "Không gọi được Zalo: " + e.message; });
      if (zaloOA.tokenError) return ctx.json(200, { warning: "Zalo OA: " + zaloOA.tokenError });
    }
    const pagesWithToken = config.get().facebook.pages.filter((t: { token: string }) => t.token);
    const pageErrors = (await Promise.all(pagesWithToken.map((t: Record<string, any>) => facebookPage.findPage(t)))).filter(Boolean);
    pageErrors.push(...config.get().facebook.pages.filter((t: { token: string }) => !t.token).map((t: { id: string; name?: string }) => `Trang ${t.name || t.id}: chưa có Page access token`));
    if (pageErrors.length) return ctx.json(200, { warning: "Fanpage: " + pageErrors.join(" · ") });
    return ctx.json(200, {});
  }

  @Post("api/tags-templates")
  @Access("public")
  @RawHandler()
  async postApiTagsTemplates(ctx: RequestContext) {
    const { config, patchConfig, inbox } = this.svc;

    const m = await ctx.readJson(1e5);
    // Mục không gửi thì giữ nguyên (không được coi là "xoá hết"); gửi sai kiểu thì từ chối.
    const rawTags = m.tags ?? config.get().tags, rawTemplates = m.templates ?? config.get().templates;
    if (![rawTags, rawTemplates].every((list) => Array.isArray(list) && list.every(isRecord))) return ctx.json(400, { error: "Danh sách thẻ hoặc mẫu trả lời không hợp lệ." });
    // Dòng điền dở phải được báo, không lặng lẽ bỏ (thẻ trống tên còn bị gỡ khỏi mọi cuộc chat).
    const blank = (v: unknown) => !String(v ?? "").trim();
    if ((rawTags as Record<string, string>[]).some((t) => blank(t.name) && (!blank(t.keywords) || config.get().tags.some((o: { id: string }) => o.id === t.id))))
      return ctx.json(400, { error: "Thẻ không được để trống tên. Muốn bỏ thẻ thì bấm Xoá." });
    if ((rawTemplates as Record<string, string>[]).some((x) => blank(x.shortcut) !== blank(x.text))) return ctx.json(400, { error: "Câu mẫu cần đủ tên tắt và nội dung." });
    if (Array.isArray(m.drip) && m.drip.some((r) => isRecord(r) && blank(r.tagId) !== blank(r.text))) return ctx.json(400, { error: "Luật nhắc cần đủ thẻ và nội dung." });
    const tags = (rawTags as Record<string, string>[]).slice(0, 30).map((t) => ({
      id: /^t[\w]{1,12}$/.test(t.id) ? t.id : "t" + crypto.randomBytes(3).toString("hex"),
      name: String(t.name || "").trim().slice(0, 30), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#868e96",
      keywords: String(t.keywords || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20).join(", ").slice(0, 300) })).filter((t: {name: string}) => t.name);
    const templates = (rawTemplates as Record<string, string>[]).slice(0, 100).map((x) => ({ shortcut: String(x.shortcut || "").trim().replace(/\s+/g, "-").slice(0, 20), text: String(x.text || "").trim().slice(0, 2000) }))
      .filter((x: { shortcut: string; text: string }) => x.shortcut && x.text);
    for (const old of config.get().tags) if (!tags.some((t: { id: string }) => t.id === old.id)) await inbox.removeTag(old.id);   // thẻ bị xoá → gỡ khỏi các cuộc
    // Luật nhắc chỉ ghi khi client gửi `drip` (bản cũ không gửi thì giữ nguyên); luật trỏ tới thẻ không còn thì bỏ.
    const drip = Array.isArray(m.drip)
      ? normalizeDripRules(m.drip).filter((r, i, all) => tags.some((t: { id: string }) => t.id === r.tagId) && all.findIndex((x) => x.id === r.id) === i).slice(0, MAX_DRIP_RULES)
      : config.get().drip;
    patchConfig({ tags, templates, drip });
    return ctx.json(200, { tags, templates, drip });
  }

  @Post("api/business-profile")
  @Access("public")
  @RawHandler()
  async postApiBusinessProfile(ctx: RequestContext) {
    const body = await ctx.readBody(2e4);
    let input: unknown;
    try { input = JSON.parse(body.toString()); }
    catch { return ctx.json(400, { error: "Dữ liệu hồ sơ không hợp lệ." }); }
    const parsed = parseProfileChange(input);
    const businessProfile = parsed && input && typeof input === "object" ? { ...readProfileForm().businessProfile, ...parsed, ...Object.fromEntries(["products","audience","usp","tone","avoid"].filter(key => key in input && !(key in parsed)).map(key => [key, ""])) } : parsed;
    if (businessProfile === undefined) return ctx.json(400, { error: "Kiểm tra tên, ngành hàng và danh sách từ khoá, đối thủ (tối đa 10 mục mỗi loại)." });
    writeBusinessProfile(businessProfile);
    return ctx.json(200, { businessProfile });
  }
}
