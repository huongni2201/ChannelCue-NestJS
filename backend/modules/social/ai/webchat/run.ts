import { MAY_HAVE_SENT } from "../../../../../shared/video-jobs.js";
import { asError } from "../../../../infrastructure/errors.js";
import { getDb } from "../../../../infrastructure/store.js";
import { createLogger, errorMeta } from "../../../../infrastructure/logger.js";
import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";
import { aiAccounts, openBalanced } from "./pool.js";
import { driverFor } from "./index.js";
import { agyPath, AGY_MODEL, askAgy, makeAgyImage } from "../agy.js";
import { providerAllowed, PROVIDERS, PROVIDER_LABELS, isWebProvider, readAiSettings, type Provider, type Purpose } from "./settings.js";
import type { Media, MediaKind, WebChatDriver } from "./types.js";
import type { Page } from "playwright-core";

const wcLog = createLogger("webchat");

export function aiProblem(purpose: Purpose = "rewrite"): string {
  const ai = readAiSettings(getDb().settings, purpose);
  if (!ai.provider) return "chưa chọn nhà cung cấp video AI ở Cài đặt";
  if (ai.provider === "agy") return agyPath() ? "" : "chưa cài Antigravity CLI (agy)";
  if (!aiAccounts(ai.provider).length) return "chưa có tài khoản AI nào thuộc nhà cung cấp đã chọn (thêm ở Thêm kênh)";
  return "";
}

export interface WebChatStatus {
  ready: boolean;
  provider: Provider | "";
  providerLabel: string;
  accountLabel: string;
  problem: string;
  providers: { id: Provider; label: string }[];
}

/** Trạng thái AI theo loại tác vụ. */
export function webChatStatus(purpose: Purpose = "research"): WebChatStatus {
  const db = getDb();
  const ai = readAiSettings(db.settings, purpose);
  const problem = aiProblem(purpose);
  const n = isWebProvider(ai.provider) ? aiAccounts(ai.provider).length : 0;
  return {
    ready: !problem,
    provider: ai.provider,
    providerLabel: ai.provider ? PROVIDER_LABELS[ai.provider] : "",
    accountLabel: ai.provider === "agy" ? "đăng nhập agy trên máy" : n ? `${n} tài khoản, tự cân bằng tải` : "",
    problem,
    providers: PROVIDERS.filter((id) => providerAllowed(id, purpose)).map((id) => ({ id, label: PROVIDER_LABELS[id] })),
  };
}

/** Chạy một việc bằng agy: kiểm tra cấu hình, ghi mức dùng, ghi log như phiên trình duyệt. */
async function viaAgy<T extends { tokens: number }>(purpose: Purpose, job: () => Promise<T>): Promise<T> {
  const problem = aiProblem(purpose);
  if (problem) throw new Error(problem);
  const started = Date.now();
  await recordAiUsage(purpose, "agy", AGY_MODEL, "api_calls", 1);
  try {
    const out = await job();
    await recordAiUsage(purpose, "agy", AGY_MODEL, "tokens", out.tokens);
    wcLog.debug(`Hoàn thành việc agy trong ${Date.now() - started}ms`, { purpose });
    return out;
  } catch (err) {
    wcLog.error(`Việc agy lỗi sau ${Date.now() - started}ms`, errorMeta(err, { purpose }));
    throw err;
  }
}

export function webMediaStatus(): WebChatStatus {
  return webChatStatus("media");
}

export function webVideoStatus(): WebChatStatus {
  return webChatStatus("video");
}

export const resolveTryOnPurpose = () => "tryon" as const;

export function webTryOnStatus(): WebChatStatus {
  return webChatStatus("tryon");
}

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

export function resolveTextPurpose(preferred: Purpose = "write"): Purpose {
  return preferred;
}

export function webTextStatus(preferred: Purpose = "write"): WebChatStatus {
  return webChatStatus(resolveTextPurpose(preferred));
}

/** Gửi yêu cầu văn bản qua nhà cung cấp đã chọn. */
export async function askWebChat(prompt: string, opts?: { timeoutMs?: number; purpose?: Purpose; files?: string[]; background?: boolean }): Promise<{ text: string; provider: Provider }> {
  const purpose = opts?.purpose ?? "research";
  if (purpose === "video") throw new Error("Không dùng cấu hình video cho văn bản");
  if (readAiSettings(getDb().settings, purpose).provider !== "agy") {
    return inChat(purpose, async (d, page, provider) => {
      await d.send(page, prompt, { files: opts?.files });
      return { text: await d.readReply(page, opts), provider };
    });
  }
  const { text } = await viaAgy(purpose, () => askAgy(prompt, { timeoutMs: opts?.timeoutMs, files: opts?.files, background: opts?.background }));
  return { text, provider: "agy" };
}

/** Gửi danh sách tin nhắn (system/user/assistant) qua nhà cung cấp đã chọn. */
export async function askWebChatMessages(
  messages: ChatMessage[],
  opts?: { timeoutMs?: number; purpose?: Purpose; files?: string[]; background?: boolean },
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

/** Tạo ảnh hoặc video (có thể kèm ảnh tham chiếu) rồi tải kết quả về. */
export async function makeWebMedia(kind: MediaKind, prompt: string, opts?: { files?: string[]; purpose?: Purpose }): Promise<Media & { provider: Provider }> {
  const purpose = kind === "video" ? "video" : opts?.purpose === "tryon" ? "tryon" : "media";
  if (readAiSettings(getDb().settings, purpose).provider === "agy") {
    const { buf, type } = await viaAgy(purpose, () => makeAgyImage(prompt, { files: opts?.files }));
    return { buf, type, provider: "agy" };
  }
  return inChat(purpose, async (d, page, provider) => ({ ...(await sendForMedia(d, page, kind, prompt, opts?.files)), provider }));
}

/** Video tốn lượt: gửi đúng một lần (đính ảnh hỏng thì không gửi); lỗi sau khi gửi được đánh dấu để không ai tự gửi lại. */
export async function sendForMedia(d: Pick<WebChatDriver, "send" | "readMedia">, page: Page, kind: MediaKind, prompt: string, files?: string[]) {
  let sent = false;
  try {
    await d.send(page, prompt, { files, ...(kind === "video" ? { beforeSubmit: async () => { sent = true; } } : {}) });
    return await d.readMedia(page, kind);
  } catch (caught) {
    if (!sent) throw caught;
    throw Object.assign(new Error(`${MAY_HAVE_SENT}. Kiểm tra trên trang AI trước khi tạo lại. Lỗi: ${asError(caught).message}`, { cause: caught }), { code: "may_have_sent" });
  }
}
