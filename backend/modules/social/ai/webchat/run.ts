import { defaultTaskModel, taskModel } from "../../../../../shared/ai-video-provider.js";
import type { SocialTask } from "../../../../../shared/ai-inspector.js";
import { MAY_HAVE_SENT } from "../../../../../shared/video-jobs.js";
import { asError } from "../../../../infrastructure/errors.js";
import { getDb } from "../../../../infrastructure/store.js";
import { createLogger, errorMeta } from "../../../../infrastructure/logger.js";
import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";
import { aiAccounts, openBalanced } from "./pool.js";
import { driverFor } from "./index.js";
import { agyPath, AGY_MODEL, askAgy, makeAgyImage, makeAgyVideoEdit } from "../agy.js";
import { askCodex, codexPath, makeCodexImage } from "../codex.js";
import { wantsVideoSkills } from "../../../../infrastructure/video-prompt.js";
import { addNote, recordCall, type SegmentInput } from "../../../../infrastructure/ai-trace/index.js";
import { providerAllowed, PROVIDERS, PROVIDER_LABELS, isWebProvider, isCliProvider, readAiSettings, type CliProvider, type Provider, type Purpose, parallelLimit } from "./settings.js";
import type { Media, MediaKind, WebChatDriver } from "./types.js";
import type { Page } from "playwright-core";

const wcLog = createLogger("webchat");

/** `override`: nhà cung cấp chọn riêng cho một lượt, không đụng cấu hình chung. */
export function aiProblem(purpose: Purpose = "rewrite", override?: Provider): string {
  const provider = override ?? readAiSettings(getDb().settings, purpose).provider;
  if (!provider) return "chưa chọn nhà cung cấp video AI ở Cài đặt";
  if (provider === "agy") return agyPath() ? "" : "chưa cài Antigravity CLI (agy)";
  if (provider === "codex") return codexPath() ? "" : "chưa cài Codex CLI";
  if (!aiAccounts(provider).length) return "chưa có tài khoản AI nào thuộc nhà cung cấp đã chọn (thêm ở Thêm kênh)";
  return "";
}

interface WebChatStatus {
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
    accountLabel: isCliProvider(ai.provider) ? `đăng nhập ${ai.provider} trên máy` : n ? `${n} tài khoản, tự cân bằng tải` : "",
    problem,
    providers: PROVIDERS.filter((id) => providerAllowed(id, purpose)).map((id) => ({ id, label: PROVIDER_LABELS[id] })),
  };
}

const agyModelFor = (key: string) => taskModel(getDb().settings, key) || defaultTaskModel(key);
/** Codex luôn dùng model mặc định của CLI nên để trống. */
const cliModelFor = (provider: CliProvider, key: string) => provider === "agy" ? agyModelFor(key) : "";

/** Chạy một việc bằng CLI trên máy: kiểm tra cấu hình, ghi mức dùng, ghi log như phiên trình duyệt. */
async function viaCli<T extends { tokens: number }>(purpose: Purpose, provider: CliProvider, model: string, job: () => Promise<T>): Promise<T> {
  const problem = aiProblem(purpose, provider);
  if (problem) throw new Error(problem);
  const started = Date.now();
  await recordAiUsage(purpose, provider, model, "api_calls", 1);
  try {
    const out = await job();
    await recordAiUsage(purpose, provider, model, "tokens", out.tokens);
    wcLog.debug(`Hoàn thành việc ${provider} trong ${Date.now() - started}ms`, { purpose });
    return out;
  } catch (err) {
    wcLog.error(`Việc ${provider} lỗi sau ${Date.now() - started}ms`, errorMeta(err, { purpose }));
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

async function inChat<T>(purpose: Purpose, fn: (driver: WebChatDriver, page: Page, provider: Provider) => Promise<T>, override?: Provider): Promise<T> {
  const problem = aiProblem(purpose, override);
  if (problem) throw new Error(problem);
  const provider = override ?? readAiSettings(getDb().settings, purpose).provider;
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

interface AskOptions {
  timeoutMs?: number;
  purpose?: Purpose;
  /** Việc cụ thể, chỉ để AI Inspector đặt tên; không đổi cấu hình hay mức dùng. */
  task?: SocialTask;
  files?: string[];
  /** Việc nền: agy xếp sau yêu cầu người dùng đang chờ. */
  background?: boolean;
  /** agy chạy ở hàng song song; nhà cung cấp khác bỏ qua. */
  parallel?: boolean;
  /** Ép nhà cung cấp cho riêng lượt này. */
  provider?: Provider;
  /** Model cho lượt ép `agy`; bỏ trống là model mặc định. */
  model?: string;
  /** Dừng tiến trình agy của lượt này; đường trình duyệt không hủy được. */
  signal?: AbortSignal;
  /** Nguồn của từng phần prompt, chỉ cho AI Inspector: không đổi chữ được gửi. */
  segments?: () => SegmentInput[];
}

// Một chỗ ghi nhận cho mọi lời gọi AI của Social (trình duyệt và agy).
function traced<T>(purpose: Purpose, provider: string, prompt: string, run: () => Promise<T>, opts: { model?: string; task?: SocialTask; files?: string[]; segments?: () => SegmentInput[]; media?: boolean }, describe: (result: T) => { parsed?: string; tokens?: number }) {
  const files = opts.files?.length ?? 0;
  const agy = provider === "agy";
  return recordCall<T>({
    botId: "social", source: `social.${opts.task ?? purpose}`, purpose, provider: provider || "unknown", model: agy ? opts.model ?? AGY_MODEL : "",
    captureBoundary: opts.media ? "media-prompt" : agy ? "agy-stdin" : provider === "codex" ? "codex-stdin" : "webchat-composer",
    request: () => ({ prompt, files }),
    parameters: { files },
    segments: opts.segments ?? (() => [{ category: "unknown", role: "user", sourceType: `social.${purpose}.prompt`, content: prompt }]),
    describe: (result) => {
      const { parsed, tokens } = describe(result);
      // agy chỉ báo tổng token, không chia vào/ra.
      return { parsed: parsed ?? null, response: parsed ?? null, usage: tokens ? { totalTokens: tokens } : null };
    },
  }, () => {
    if (agy && (files || opts.media)) addNote(opts.media ? "agy bọc thêm câu lệnh tạo ảnh quanh prompt: chuỗi đưa vào stdin không quan sát đầy đủ." : `agy nối thêm đường dẫn tạm của ${files} ảnh vào cuối prompt.`);
    if (agy && wantsVideoSkills(prompt)) addNote("agy nạp thêm tài liệu skill video qua AGENTS.md: nội dung đó không nằm trong lần ghi này.");
    return run();
  });
}

export const canEditVideo = () => agyPath() !== "";

/** Giao các clip cho agy dựng thành một video (agy được chạy lệnh trong lượt này). */
export async function editWebVideo(inputs: string[], output: string, prompt: string, opts: { signal?: AbortSignal } = {}): Promise<void> {
  const model = agyModelFor("video-edit");
  await traced("video", "agy", prompt, async () => {
    await recordAiUsage("video", "agy", model, "api_calls", 1);
    const out = await makeAgyVideoEdit(inputs, output, prompt, { ...opts, model });
    await recordAiUsage("video", "agy", model, "tokens", out.tokens);
    return out;
  }, { model }, (r) => ({ tokens: r.tokens }));
}

const WATCH_TIMEOUT_MS = 5 * 60_000;
export const canWatchVideo = () => aiAccounts("gemini").length > 0;

/** Gemini web xem video rồi trả lời bằng chữ. Không có công cụ nào trên máy nên dùng được với video tải từ mạng. */
export async function watchWebVideo(file: string, prompt: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  return traced("video", "gemini", prompt, async () => {
    const session = openBalanced("gemini");
    const stop = () => void session.close().catch(() => {});
    opts.signal?.addEventListener("abort", stop, { once: true });
    try {
      opts.signal?.throwIfAborted();
      const driver = driverFor("gemini");
      const page = await session.newPage();
      await driver.newChat(page);
      await recordAiUsage("video", "gemini", "", "browser_tasks", 1);
      // Có beforeSubmit thì đính kèm hỏng sẽ ném lỗi thay vì gửi mà không có video.
      await driver.send(page, prompt, { files: [file], beforeSubmit: async () => {} });
      return await driver.readReply(page, { timeoutMs: WATCH_TIMEOUT_MS });
    } finally {
      opts.signal?.removeEventListener("abort", stop);
      await session.close().catch(() => {});
    }
  }, { files: [file] }, (text) => ({ parsed: text }));
}

/** Số việc chữ nên gọi cùng lúc: chỉ agy chạy song song (AI web dùng chung tài khoản trình duyệt, codex một việc một lúc). */
export const textConcurrency = (purpose: Purpose) => webChatStatus(purpose).provider === "agy" ? parallelLimit(getDb().settings.aiParallel) : 1;

/** Gửi yêu cầu văn bản qua nhà cung cấp đã chọn. */
export async function askWebChat(prompt: string, opts?: AskOptions): Promise<{ text: string; provider: Provider }> {
  const purpose = opts?.purpose ?? "research";
  if (purpose === "video") throw new Error("Không dùng cấu hình video cho văn bản");
  const provider = opts?.provider ?? readAiSettings(getDb().settings, purpose).provider;
  if (!isCliProvider(provider)) {
    return traced(purpose, provider, prompt, () => inChat(purpose, async (d, page, provider) => {
      await d.send(page, prompt, { files: opts?.files });
      return { text: await d.readReply(page, opts), provider };
    }, opts?.provider), { task: opts?.task, files: opts?.files, segments: opts?.segments }, (r) => ({ parsed: r.text }));
  }
  // Lượt ép `agy` (ghế Gemini của hội đồng) dùng model mặc định: model theo việc có thể là Claude.
  const model = opts?.provider === "agy" ? opts.model || AGY_MODEL : cliModelFor(provider, opts?.task ?? purpose);
  const cli = { timeoutMs: opts?.timeoutMs, files: opts?.files, background: opts?.background, parallel: opts?.parallel };
  const { text } = await traced(purpose, provider, prompt, () => viaCli(purpose, provider, model, () => provider === "agy" ? askAgy(prompt, { ...cli, model, signal: opts?.signal }) : askCodex(prompt, cli)),
    { model, task: opts?.task, files: opts?.files, segments: opts?.segments }, (r) => ({ parsed: r.text, tokens: r.tokens }));
  return { text, provider };
}

/** Gửi danh sách tin nhắn (system/user/assistant) qua nhà cung cấp đã chọn. */
export async function askWebChatMessages(
  messages: ChatMessage[],
  opts?: AskOptions,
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
    segments: opts?.segments ?? (() => messageSegments(messages)),
  });
}

/** Phân loại mặc định theo vai của từng tin; tin user cuối là câu đang hỏi. */
function messageSegments(messages: ChatMessage[]): SegmentInput[] {
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  return messages.flatMap((m, i) => {
    const content = String(m?.content || "").trim();
    if (!content) return [];
    const category = m.role === "system" ? "system" : i === lastUser ? "user_message" : "history";
    return [{ role: m.role, category, sourceType: `social.message.${m.role}`, content } satisfies SegmentInput];
  });
}

/** Tạo ảnh hoặc video (có thể kèm ảnh tham chiếu) rồi tải kết quả về. */
export async function makeWebMedia(kind: MediaKind, prompt: string, opts?: { files?: string[]; purpose?: Purpose; task?: SocialTask }): Promise<Media & { provider: Provider }> {
  const purpose = kind === "video" ? "video" : opts?.purpose === "tryon" ? "tryon" : "media";
  const provider = readAiSettings(getDb().settings, purpose).provider;
  if (isCliProvider(provider)) {
    const model = cliModelFor(provider, opts?.task ?? purpose);
    const files = opts?.files;
    const { buf, type } = await traced(purpose, provider, prompt, () => viaCli(purpose, provider, model, () => provider === "agy" ? makeAgyImage(prompt, { model, files }) : makeCodexImage(prompt, { files })),
      { model, task: opts?.task, files, media: true }, (r) => ({ tokens: r.tokens }));
    return { buf, type, provider };
  }
  return traced(purpose, provider, prompt, () => inChat(purpose, async (d, page, provider) => ({ ...(await sendForMedia(d, page, kind, prompt, opts?.files)), provider })),
    { task: opts?.task, files: opts?.files, media: true }, () => ({}));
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
