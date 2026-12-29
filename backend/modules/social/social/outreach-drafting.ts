import { fingerprint, type SegmentInput } from "../../../infrastructure/ai-trace/index.js";
import { render, renderVariants } from "../../../infrastructure/spin.js";
import { NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { context, contextSegments, shopFacts } from "../ai/javis.js";
import { dataBlock, factsIn, unbackedFact } from "../ai/webchat/prompt.js";
import { maskPhones } from "./leads.js";
import { DEFAULT_TEMPLATES, INTENT_TEMPLATES, MAX_LEN, PHONE_TEMPLATE, detectIntent, getSettings } from "./outreach-settings.js";
import type { DraftOptions } from "./outreach-settings.js";

/* --------------------------------- soạn tin -------------------------------- */

/** Rút gọn nội dung bài viết để làm ngữ cảnh cho mẫu tin. */
export function snippet(text: string, n = 140) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n).trim()}…` : s;
}

/** Tên gọi khi xưng hô: "Nguyễn Văn A" -> giữ nguyên; rỗng -> "bạn". */
export function authorName(lead: Record<string, any>) {
  const a = String(lead?.author || "")
    .replace(/[·•]/g, " ")
    .replace(/Theo dõi/gi, "")
    .trim();
  return a.split(/\s+/).slice(0, 4).join(" ") || "";
}

export function buildContext(lead: Record<string, any>, extra: {page?: string} = {}) {
  return {
    author: authorName(lead),
    phone: (lead?.phones || [])[0] || "",
    group: lead?.groupName || lead?.group || "",
    snippet: snippet(lead?.text),
    // rawText: toàn văn bài viết, dùng để đoán ý định (không in vào tin nhắn).
    rawText: String(lead?.text || "").slice(0, 2000),
    keyword: (lead?.keywords || [])[0] || "",
    page: extra.page || "",
    ...extra,
  };
}

/** Bỏ các khối {#if x}…{/if} mà x rỗng, để biết mẫu có dùng biến nào thật sự. */
function stripFalseBlocks(tpl: string, ctx: Record<string,string>) {
  let out = String(tpl);
  const re = /\{#if ([A-Za-z_$][\w$]*)\}([\s\S]*?)\{\/if\}/g;
  for (let i = 0; i < 10 && re.test(out); i += 1) {
    out = out.replace(re, (_m, name, body) => (String(ctx[name] ?? "").trim() ? body : ""));
  }
  return out;
}

/**
 * Mẫu này có dùng được với ngữ cảnh hiện tại không?
 *  - Biến không có fallback (vd {{phone}}) mà ctx rỗng -> loại.
 *  - Khối {#if} đã bị cắt nếu rỗng, nên {{group}} trong đó không bị tính oan.
 */
export function templateFits(tpl: string, ctx: Record<string,string>) {
  const body = stripFalseBlocks(tpl, ctx);
  for (const m of body.matchAll(/\{\{([A-Za-z_$][\w$]*)(\|[^}]*)?\}\}/g)) {
    if (m[2] !== undefined) continue; // có fallback -> luôn dùng được
    if (!String(ctx[m[1]] ?? "").trim()) return false;
  }
  return true;
}

/**
 * Chọn mẫu phù hợp nhất.
 *
 * Thứ tự ưu tiên:
 *  1. Mẫu SĐT — chỉ khi bài viết THẬT SỰ có số, và người dùng không tự đặt mẫu.
 *  2. Mẫu của chính ý định bài viết (buy/sell/hire/…).
 *  3. Mẫu chung.
 *  4. Mẫu người dùng tự thêm.
 */
export function chooseTemplate(settings = getSettings(), ctx: Record<string, string> = {}, opts: DraftOptions = {}) {
  const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
  const pick = (arr: string[]) => arr[Math.floor(rng() * arr.length) % arr.length];

  if (opts.template) {
    return templateFits(opts.template, ctx) ? opts.template : null;
  }

  const own = [settings.templateOverride, ...(settings.customTemplates || [])].filter(
    (x) => typeof x === "string" && x.trim(),
  );
  if (own.length) {
    const myFits = own.filter((t) => templateFits(t, ctx));
    const usable = myFits.filter((t) =>
      t.includes("{{phone}}") ? !!ctx.phone : true,
    );
    if (usable.length) return pick(usable);
  }

  const fits = (arr: string[]) => arr.filter((t) => templateFits(t, ctx));

  // SĐT: chỉ dùng khi có số, vì mẫu này nhắc tới số cụ thể.
  if (ctx.phone) {
    const phonePool = fits([PHONE_TEMPLATE]);
    if (phonePool.length && rng() < 0.5) return pick(phonePool);
  }

  const intent = opts.intent || detectIntent(ctx.rawText || ctx.snippet).intent;
  const intentPool = fits(INTENT_TEMPLATES[intent] || []);
  if (intentPool.length) return pick(intentPool);

  const general = fits(DEFAULT_TEMPLATES);
  if (general.length) return pick(general);

  // Cuối cùng: mẫu nào chạy được thì dùng (thường là mẫu chỉ có fallback).
  return DEFAULT_TEMPLATES[0];
}

/** Soạn 1 tin cho 1 lead bằng template + spin. */
export function draftFromTemplate(lead: Record<string, any>, settings = getSettings(), opts: DraftOptions = {}) {
  const ctx = buildContext(lead, opts.context);
  const tpl = opts.template || chooseTemplate(settings, ctx, opts) || DEFAULT_TEMPLATES[0];
  const text = render(tpl, ctx, { maxLength: MAX_LEN, rng: opts.rng });
  const intent = detectIntent(lead?.text || "").intent;
  return { text, template: tpl, ctx, intent };
}

/** Xem trước N phương án cho 1 lead (không ghi vào db). */
export function previewTemplate(template: string, lead: Record<string, any>, n = 3, opts: DraftOptions = {}) {
  const ctx = buildContext(lead, opts.context);
  const settings = getSettings();
  const tpl = template || chooseTemplate(settings, ctx, opts) || DEFAULT_TEMPLATES[0];
  return renderVariants(tpl, ctx, n, { maxLength: MAX_LEN, rng: opts.rng });
}

/* ---------------------------------- AI ----------------------------------- */

const AI_SYSTEM = [
  "Bạn là nhân viên kinh doanh người Việt, viết tin nhắn chào hàng qua Facebook Messenger.",
  "Yêu cầu bắt buộc:",
  "- Tiếng Việt, lịch sự, ngắn gọn (tối đa 400 ký tự), không dùng emoji.",
  "- Xưng 'em', gọi người nhận theo tên nếu có; tên được ghi là [TEN] thì giữ đúng chuỗi đó.",
  "- Nêu đúng nhu cầu đọc được từ bài viết của họ, rồi nối với đúng một sản phẩm/dịch vụ của cửa hàng nếu hợp.",
  "- Chưa có thông tin cửa hàng, hoặc cửa hàng không bán thứ họ cần: chỉ hỏi thêm nhu cầu, không nói là có hàng.",
  "- Không ghi giá, %, ưu đãi, số điện thoại hay link nào không có trong thông tin cửa hàng, kể cả số lấy từ bài của họ.",
  `- ${NO_INVENT_RULE}`,
  "- Kết thúc bằng một câu hỏi để họ trả lời.",
  "- Chỉ trả về nội dung tin nhắn, không giải thích, không đặt trong ngoặc kép.",
].join("\n");

export function aiUserPrompt(settings: Record<string, any>, ctx: Record<string,string>) {
  const base = settings.aiPrompt?.trim();
  if (base) return render(base, ctx, { maxLength: 1500 });
  return [
    `Tên người nhận: ${ctx.author || "chưa rõ"}`,
    ctx.group ? `Nhóm Facebook: ${ctx.group}` : "",
    ctx.snippet ? dataBlock("Bài viết của họ", maskPhones(ctx.snippet)) : "",
    "Viết 1 tin nhắn chào hàng phù hợp.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Soạn tin bằng AI trình duyệt đã cấu hình trong Cài đặt.
 * Trả { text, model } hoặc ném lỗi để nơi gọi fallback về template.
 */
/** Prompt soạn tin tiếp thị. Lượt thật và Xem trước Prompt dùng chung. */
export function outreachPrompt(lead: Record<string, any>, settings: Record<string, any>, opts: DraftOptions = {}) {
  const ctx = buildContext(lead, opts.context);
  // Tên và số điện thoại của khách không rời máy: số bị che, tên điền vào sau khi AI trả lời.
  const hidden = { ...ctx, author: ctx.author ? "[TEN]" : "", phone: "", snippet: maskPhones(ctx.snippet) };
  const shop = context();
  const messages: import("../ai/webchat/run.js").ChatMessage[] = [
    { role: "system", content: `${AI_SYSTEM}${shop ? "\n\nThông tin cửa hàng:\n" + shop : ""}` },
    { role: "user", content: aiUserPrompt(settings, hidden) },
  ];
  const custom = Boolean(settings.aiPrompt?.trim());
  const segments = (): SegmentInput[] => [
    { role: "system", category: "default_instruction", sourceType: "social.outreach.system", content: AI_SYSTEM },
    ...contextSegments(shop),
    {
      role: "user", category: custom ? "custom_instruction" : "customer_profile", sourceType: custom ? "social.outreach.aiPrompt" : "social.outreach.lead",
      content: messages[1].content, ...(custom && { metadata: { promptFingerprint: fingerprint(String(settings.aiPrompt)) } }),
    },
  ];
  return { messages, segments, author: ctx.author };
}

export async function draftFromAi(lead: Record<string, any>, settings = getSettings(), opts: DraftOptions = {}) {
  if (!settings.useAi) throw new Error("chưa bật AI");
  const { askWebChatMessages, resolveTextPurpose } = await import("../ai/webchat/run.js");
  const { messages, segments, author } = outreachPrompt(lead, settings, opts);
  const r = await askWebChatMessages(messages, { purpose: resolveTextPurpose("write"), task: "outreach", timeoutMs: 180_000, segments, parallel: true });
  let text = String(r.text || "").trim();
  text = text.replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (!text) throw new Error("AI không trả về nội dung");
  // Tin này có thể tự gửi: có dữ kiện lạ thì nơi gọi dùng mẫu tin thay thế.
  const unbacked = unbackedFact(text, factsIn(shopFacts()));
  if (unbacked) throw new Error(`AI viết "${unbacked}" không có trong thông tin cửa hàng`);
  text = text.replaceAll("[TEN]", author || "anh/chị");
  return { text: text.slice(0, MAX_LEN), model: r.provider, credits: 0 };
}
