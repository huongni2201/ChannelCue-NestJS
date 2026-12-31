import { z } from "zod";
import { NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { context } from "../ai/javis.js";
import { tourPriceBlock } from "../../chat-hub/public-api.mjs";
import { dataBlock } from "../ai/webchat/prompt.js";
import { askWebChat, resolveTextPurpose } from "../ai/webchat/run.js";

export type AdaptPlatform = "facebook" | "tiktok" | "reels" | "youtube";

export const PLATFORM_RULES: Record<AdaptPlatform, string> = {
  facebook: "bài dài 120–250 chữ, xuống dòng dễ đọc, không đặt link trong bài (link để ở bình luận đầu)",
  tiktok: "caption dưới 150 ký tự, đúng 4 hashtag ngách",
  reels: "tiêu đề dưới 60 ký tự, gợi tò mò nhưng đúng nội dung + 1 câu mô tả",
  youtube: "tiêu đề dưới 70 ký tự + mô tả 2–3 câu",
};

function uniquePlatforms<P extends AdaptPlatform>(platforms: readonly P[]): P[] {
  const out: P[] = [];
  for (const p of platforms) {
    if (p in PLATFORM_RULES && !out.includes(p)) out.push(p);
  }
  return out;
}

export function adaptPrompt(idea: string, platforms: readonly AdaptPlatform[], shop = ""): string {
  const list = uniquePlatforms(platforms);
  if (!list.length) throw new Error("Cần chọn ít nhất một nền tảng");
  const rules = list.map((p) => `- "${p}": ${PLATFORM_RULES[p]}`).join("\n");
  const keys = list.map((p) => `"${p}"`).join(", ");
  return [
    "Hãy chuyển ý tưởng sau thành bài viết tiếng Việt phù hợp cho từng nền tảng được yêu cầu.",
    dataBlock("Ý tưởng gốc", idea.trim()),
    ...(shop ? ["Thông tin cửa hàng:\n" + shop] : []),
    NO_INVENT_RULE,
    "Yêu cầu theo từng nền tảng:",
    rules,
    `Chỉ trả về một đối tượng JSON hợp lệ chứa đúng các khóa: ${keys}. Giá trị mỗi khóa là chuỗi nội dung hoàn chỉnh, không thêm lời dẫn bên ngoài.`,
  ].join("\n\n");
}

function extractJsonBlock(text: string): string {
  const raw = String(text || "");
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fence ? fence[1] : raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Phản hồi AI không chứa đối tượng JSON hợp lệ");
  }
  return candidate.slice(start, end + 1);
}

export function parseAdaptReply<P extends AdaptPlatform = AdaptPlatform>(
  text: string,
  platforms: readonly P[],
): Record<P, string> {
  const list = uniquePlatforms(platforms);
  if (!list.length) throw new Error("Cần chọn ít nhất một nền tảng");

  const jsonText = extractJsonBlock(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Không đọc được JSON từ phản hồi AI");
  }

  const shape: Record<string, z.ZodType<string>> = {};
  for (const p of list) {
    shape[p] = z.string({ error: (issue) => issue.input === undefined ? `thiếu ${p}` : `sai định dạng ${p}` })
      .trim()
      .min(1, `nội dung trống cho ${p}`);
  }
  const res = z.object(shape).safeParse(parsed);
  if (!res.success) {
    const missing = [...new Set(res.error.issues.map((i) => String(i.path[0] || i.message)))];
    throw new Error(`Phản hồi AI thiếu hoặc không hợp lệ cho nền tảng: ${missing.join(", ")}`);
  }
  return res.data as Record<P, string>;
}

export async function adaptPost<P extends AdaptPlatform = AdaptPlatform>(
  idea: string,
  platforms: readonly P[],
): Promise<Record<P, string>> {
  const cleanIdea = String(idea || "").trim();
  if (!cleanIdea) throw new Error("Cần nhập ý tưởng trước khi viết lại");
  const list = uniquePlatforms(platforms);
  if (!list.length) throw new Error("Cần chọn ít nhất một nền tảng");

  const prompt = adaptPrompt(cleanIdea, list, [context(), tourPriceBlock()].filter(Boolean).join("\n\n"));
  const { text } = await askWebChat(prompt, {
    purpose: resolveTextPurpose("write"),
    task: "post-adapt",
    timeoutMs: 180_000,
  });
  return parseAdaptReply(text, list);
}
