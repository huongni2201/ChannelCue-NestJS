import { getDb } from "../../../../infrastructure/store.js";
import { createLogger, errorMeta } from "../../../../infrastructure/logger.js";
import { aiProblem } from "../../social/post-rewrite.js";
import { aiAccounts, openBalanced } from "./pool.js";
import { driverFor } from "./index.js";
import { PROVIDERS, PROVIDER_LABELS, isWebProvider, readAiSettings, type Provider, type Purpose } from "./settings.js";
import type { Media, MediaKind, WebChatDriver } from "./types.js";
import type { Page } from "playwright-core";

const wcLog = createLogger("webchat");

export interface WebChatStatus {
  ready: boolean;
  provider: Provider | "";
  providerLabel: string;
  accountLabel: string;
  problem: string;
  providers: { id: Provider; label: string }[];
}

/** Trạng thái cấu hình AI trình duyệt hiện tại trong Cài đặt. */
export function webChatStatus(purpose: Purpose = "research"): WebChatStatus {
  const db = getDb();
  const ai = readAiSettings(db.settings, purpose);
  const problem = aiProblem(purpose);
  const n = aiAccounts(ai.provider).length;
  return {
    ready: !problem,
    provider: ai.provider,
    providerLabel: ai.provider ? PROVIDER_LABELS[ai.provider] : "",
    accountLabel: n ? `${n} tài khoản, tự cân bằng tải` : "",
    problem,
    providers: PROVIDERS.map((id) => ({ id, label: PROVIDER_LABELS[id] })),
  };
}

/** Trạng thái cấu hình AI trình duyệt cho tạo ảnh: ưu tiên mục "media", chưa chọn riêng thì dùng chung "research". */
export function resolveMediaPurpose(): Purpose {
  const aiUse = getDb().settings?.aiUse as Record<string, { provider?: string }> | undefined;
  if (aiUse?.media !== undefined) return "media";
  if (!aiProblem("media")) return "media";
  if (!aiProblem("research")) return "research";
  return "media";
}

/** Trạng thái cấu hình AI trình duyệt cho tạo video: ưu tiên mục "video", chưa chọn riêng thì dùng "media" rồi "research". */
export function resolveVideoPurpose(): Purpose {
  const aiUse = getDb().settings?.aiUse as Record<string, { provider?: string }> | undefined;
  if (aiUse?.video !== undefined) return "video";
  if (aiUse?.media !== undefined) return "media";
  if (!aiProblem("video")) return "video";
  if (!aiProblem("media")) return "media";
  if (!aiProblem("research")) return "research";
  return "video";
}

export function webMediaStatus(): WebChatStatus {
  return webChatStatus(resolveMediaPurpose());
}

export function webVideoStatus(): WebChatStatus {
  return webChatStatus(resolveVideoPurpose());
}

/** Trạng thái cấu hình AI trình duyệt cho thay đổi trang phục: ưu tiên mục "tryon", chưa chọn riêng thì dùng "media" rồi "research". */
export function resolveTryOnPurpose(): Purpose {
  const aiUse = getDb().settings?.aiUse as Record<string, { provider?: string }> | undefined;
  if (aiUse?.tryon !== undefined) return "tryon";
  if (aiUse?.media !== undefined) return "media";
  if (!aiProblem("tryon")) return "tryon";
  if (!aiProblem("media")) return "media";
  if (!aiProblem("research")) return "research";
  return "tryon";
}

export function webTryOnStatus(): WebChatStatus {
  return webChatStatus(resolveTryOnPurpose());
}

/** Mở một tab chat mới ở nhà cung cấp đã chọn (tài khoản rảnh nhất), chạy `fn`, rồi trả tab. */
import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";

async function inChat<T>(purpose: Purpose, fn: (driver: WebChatDriver, page: Page, provider: Provider) => Promise<T>): Promise<T> {
  const problem = aiProblem(purpose);
  if (problem) throw new Error(problem);
  const ai = readAiSettings(getDb().settings, purpose);
  const provider = ai.provider;
  if (!isWebProvider(provider)) throw new Error("nhà cung cấp đã chọn không chạy bằng trình duyệt");
  const started = Date.now();
  wcLog.debug(`Mở phiên AI ${provider}`, { purpose });
  const session = openBalanced(provider);
  try {
    const driver = driverFor(provider);
    const page = await session.newPage();
    await driver.newChat(page);
    await recordAiUsage(String(purpose), provider, "", "browser_tasks", 1);
    const out = await fn(driver, page, provider);
    wcLog.debug(`Hoàn thành phiên AI ${provider} trong ${Date.now() - started}ms`, { purpose });
    return out;
  } catch (err) {
    wcLog.error(`Phiên AI ${provider} lỗi sau ${Date.now() - started}ms`, errorMeta(err, { purpose }));
    throw err;
  } finally {
    await session.close().catch(() => {});
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Trạng thái cấu hình AI trình duyệt cho các việc viết/chat: ưu tiên mục được yêu cầu, chưa chọn riêng thì rơi về write → research. */
export function resolveTextPurpose(preferred: Purpose = "write"): Purpose {
  const aiUse = getDb().settings?.aiUse as Record<string, { provider?: string }> | undefined;
  if (aiUse?.[preferred] !== undefined) return preferred;
  if (!aiProblem(preferred)) return preferred;
  if (preferred !== "write" && !aiProblem("write")) return "write";
  if (preferred !== "research" && !aiProblem("research")) return "research";
  return preferred;
}

export function webTextStatus(preferred: Purpose = "write"): WebChatStatus {
  return webChatStatus(resolveTextPurpose(preferred));
}

/** Gửi một lệnh tới web chat AI và trả phản hồi. */
export const askWebChat = (prompt: string, opts?: { timeoutMs?: number; purpose?: Purpose; files?: string[] }) =>
  inChat(opts?.purpose ?? "research", async (d, page, provider) => {
    await d.send(page, prompt, { files: opts?.files });
    return { text: await d.readReply(page, opts), provider };
  });

/** Gửi danh sách tin nhắn (system/user/assistant) qua web chat AI. */
export async function askWebChatMessages(
  messages: ChatMessage[],
  opts?: { timeoutMs?: number; purpose?: Purpose; files?: string[] },
) {
  const parts: string[] = [];
  for (const m of messages || []) {
    const body = String(m?.content || "").trim();
    if (!body) continue;
    if (m.role === "assistant") parts.push(`Trợ lý: ${body}`);
    else parts.push(body);
  }
  return askWebChat(parts.join("\n\n"), {
    ...opts,
    purpose: opts?.purpose ?? resolveTextPurpose("write"),
  });
}

/** Bảo web chat AI tạo ảnh/video (có thể kèm ảnh tham chiếu) rồi tải kết quả về. */
export const makeWebMedia = (kind: MediaKind, prompt: string, opts?: { files?: string[]; purpose?: Purpose }) =>
  inChat(opts?.purpose ?? (kind === "video" ? resolveVideoPurpose() : resolveMediaPurpose()), async (d, page, provider): Promise<Media & { provider: Provider }> => {
    await d.send(page, prompt, { files: opts?.files });
    return { ...(await d.readMedia(page, kind)), provider };
  });
