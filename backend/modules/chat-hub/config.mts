import crypto from "node:crypto";
import fs from "node:fs";
import type { DripRule } from "./domain/drip.mjs";
import { normalizeBusinessProfile } from "./domain/business-profile.mjs";
import { DEFAULT_PERSONA } from "./domain/reply-rules.mjs";
import { seal, unseal } from "../../infrastructure/secret-box.js";
import type { ChatHubConfig } from "./types.mjs";
import { createLogger } from "../../infrastructure/logger.js";

const log = createLogger("chat-hub");

export const DEFAULT_CONFIG = {
  enabled: true,
  apiBaseUrl: "https://revidapi.com",
  apiKey: "",
  model: "deepseek-v4-flash",
  fallbackModel: "kimi-k3",   // nguồn chính trễ quá timeoutSeconds thì thử model này
  timeoutSeconds: 12,
  maxOutputTokens: 800,   // model có suy nghĩ ăn ~300 token trước khi ra chữ
  persona: DEFAULT_PERSONA,
  activeHours: "",
  afterHoursReply: "",
  onErrorReply: "",
  quickReplies: [],
  ragIndexVersion: 0,   // tăng khi đổi cách lập chỉ mục tài liệu → bootstrap lập lại một lần
  // Thẻ khách [{id, name, color, keywords}] và câu trả lời mẫu [{shortcut, text}] — nhân viên dùng chung, chủ shop sửa.
  tags: [
    { id: "t1", name: "Khách mới", color: "#1c7ed6" }, { id: "t2", name: "Đang tư vấn", color: "#f08c00" },
    { id: "t3", name: "Đã chốt đơn", color: "#2f9e44" }, { id: "t4", name: "Khách sỉ", color: "#7048e8", keywords: "giá sỉ, lấy sỉ, mua sỉ, mua buôn, bán buôn, giá buôn, đại lý, số lượng lớn" },
    { id: "t5", name: "Khiếu nại", color: "#e03131", keywords: "khiếu nại, hoàn tiền, trả hàng, hàng lỗi, bị hỏng, lừa đảo" },
  ],
  templates: [
    { shortcut: "greeting", text: "Dạ em chào anh/chị, em có thể hỗ trợ gì cho mình ạ?" },
    { shortcut: "phoneNumber", text: "Anh/chị cho em xin số điện thoại và địa chỉ nhận hàng để em lên đơn ạ." },
    { shortcut: "camon", text: "Dạ em cảm ơn anh/chị đã ủng hộ shop ạ!" },
  ],
  // Luật nhắc lại khách im lặng theo thẻ [{id, tagId, afterMinutes, text, active}].
  drip: [] as DripRule[],
  // Câu bot không trả lời được → hỏi chủ qua Zalo/Telegram cá nhân (ownerChannel), chủ gõ "#số nội dung" để trả khách.
  askOwnerWhenUnsure: false,
  waitingReply: "",
  botSilentWhenAssigned: false,
  ignoreList: [],
  zalo: { replyInGroups: false, mentionName: "" },
  zaloOA: {},
  facebook: { verifyToken: crypto.randomBytes(12).toString("hex"), pages: [] },
  telegram: { token: "", replyInGroups: false, mentionName: "" },
  web: { name: "Tư vấn", color: "#2f9e44", greeting: "Dạ em chào anh/chị, em có thể giúp gì ạ?" },
};

function maskSecret(s: unknown) { return s ? "••••" + String(s).slice(-4) : ""; }
export function publicConfig(CH: Record<string, any>) {
  return {
    ...CH, businessProfile: normalizeBusinessProfile(CH.businessProfile), password: undefined, apiKey: maskSecret(CH.apiKey), staff: (CH.staff || []).map(({ id, name, department }: { id: string; name?: string; department: unknown }) => ({ id, name, department })),
    zaloOA: { ...CH.zaloOA, secretKey: maskSecret(CH.zaloOA?.secretKey), oaSecretKey: maskSecret(CH.zaloOA?.oaSecretKey), accessToken: maskSecret(CH.zaloOA?.accessToken), refreshToken: maskSecret(CH.zaloOA?.refreshToken) },
    facebook: { ...CH.facebook, appSecret: maskSecret(CH.facebook?.appSecret), pages: (CH.facebook?.pages || []).map((t: { token: string }) => ({ ...t, token: maskSecret(t.token) })) },
    telegram: { ...CH.telegram, token: maskSecret(CH.telegram?.token) },
    woocommerce: { ...CH.woocommerce, consumerKey: maskSecret(CH.woocommerce?.consumerKey), consumerSecret: maskSecret(CH.woocommerce?.consumerSecret) },
    postSheetSecret: undefined,
    publishing: undefined,   // token kênh đăng chỉ đi qua /api/post-channels (đã bỏ bí mật)
    web: { ...DEFAULT_CONFIG.web, ...CH.web },
  };
}
export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

type Shape = "string" | "number" | "boolean" | "list" | "records" | { [key: string]: Shape };
const CONFIG_SHAPE: { [key: string]: Shape } = {
  enabled: "boolean", askOwnerWhenUnsure: "boolean", unlinkOwner: "boolean",
  apiKey: "string", model: "string", fallbackModel: "string", persona: "string", activeHours: "string", afterHoursReply: "string", onErrorReply: "string", waitingReply: "string",
  timeoutSeconds: "number", maxOutputTokens: "number", quickReplies: "records", ignoreList: "list",
  zalo: { replyInGroups: "boolean", mentionName: "string" },
  telegram: { replyInGroups: "boolean", mentionName: "string", token: "string" },
  web: { name: "string", color: "string", greeting: "string" },
  zaloOA: { appId: "string", secretKey: "string", oaSecretKey: "string", refreshToken: "string", accessToken: "string", verifyFileName: "string", verifyContent: "string" },
  facebook: { appSecret: "string", pages: "records" },
};
function fits(value: unknown, shape: Shape): boolean {
  if (value === undefined || value === null) return true;
  if (typeof shape === "object") return isRecord(value) && Object.entries(shape).every(([key, inner]) => fits(value[key], inner));
  if (shape === "list") return Array.isArray(value);
  if (shape === "records") return Array.isArray(value) && value.every(isRecord);
  if (shape === "number") return typeof value === "number" || typeof value === "string";
  return typeof value === shape;
}
const given = (v: unknown) => Object.fromEntries(Object.entries(isRecord(v) ? v : {}).filter(([, x]) => x !== null));

/** Form cài đặt: mục vắng (hoặc null, ví dụ ô số bỏ trống) giữ giá trị đang lưu; có mục sai kiểu thì trả null. */
export function mergeConfigChange(current: Record<string, any>, input: Record<string, unknown>): Record<string, any> | null {
  if (!fits(input, CONFIG_SHAPE)) return null;
  const merged: Record<string, any> = { ...current, unlinkOwner: false, ...given(input) };
  for (const [key, shape] of Object.entries(CONFIG_SHAPE)) if (typeof shape === "object") merged[key] = { ...current[key], ...given(input[key]) };
  return merged;
}

// Ô nào khách để nguyên "••••xxxx" thì giữ giá trị cũ.
export const keepIfMasked = <T, U>(incoming: T, current: U): T | U => (typeof incoming === "string" && incoming.startsWith("••••") ? current : incoming);

// Tên khóa chứa bí mật; "appPassword" là Application Password của WordPress.
const SECRET_FIELD = /(token|secret|key|password)$/i;

/** Trả bản sao với mọi chuỗi bí mật đã qua `fn`; không sửa object gốc. */
function mapSecrets(value: unknown, fn: (s: string) => string, name = ""): any {
  if (typeof value === "string") return value && SECRET_FIELD.test(name) ? fn(value) : value;
  if (Array.isArray(value)) return value.map((v) => mapSecrets(v, fn, name));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapSecrets(v, fn, k)]));
  return value;
}
const sealOnce = (s: string) => (s.startsWith("enc1:") ? s : seal(s));
/** Giải một giá trị đọc từ config.json; chữ thường (tệp cũ) giữ nguyên, không giải được thì null. */
export const openSecret = (s: string) => (s.startsWith("enc1:") ? unseal(s) : s);

/** Đọc config.json. Tệp hỏng thì dùng bản tốt gần nhất (`.bak`) và giữ tệp hỏng ở `.corrupt`; không có bản tốt thì dừng module, không ghi đè. */
function readConfig(file: string): unknown {
  const parse = (from: string) => JSON.parse(fs.readFileSync(from, "utf8"));
  try {
    return parse(file);
  } catch (error) {
    let good: unknown;
    try { good = parse(file + ".bak"); }
    catch { throw new Error(`Tệp ${file} bị hỏng và không có bản tốt để thay. Sửa hoặc khôi phục tệp này rồi mở lại.`, { cause: error }); }
    fs.copyFileSync(file, file + ".corrupt");
    fs.copyFileSync(file + ".bak", file);
    log.warn("config.json bị hỏng, đang dùng bản tốt gần nhất. Kiểm tra lại cấu hình Kênh Chat.", { kept: file + ".corrupt" });
    return good;
  }
}

/** Cấu hình nằm trong config.json (bí mật được mã hoá, chmod 0600, ghi atomic). Tên tệp giữ nguyên; khóa bên trong là tiếng Anh. */
export class ConfigStore {
  private cfg: ChatHubConfig;

  constructor(private readonly file: string, env: NodeJS.ProcessEnv) {
    let unreadable = false;
    const stored = fs.existsSync(file) ? mapSecrets(readConfig(file), (s) => openSecret(s) ?? (unreadable = true, "")) : {};
    // Mã hoá trên máy/tài khoản khác: giữ bản gốc trước khi ghi đè, ô bỏ trống để người dùng nhập lại.
    if (unreadable) fs.copyFileSync(file, `${file}.undecryptable`);
    const CH: ChatHubConfig = { ...DEFAULT_CONFIG, ...stored };
    if (env.BUFFER_API_KEY) CH.publishing = { ...CH.publishing, bufferKey: env.BUFFER_API_KEY };   // .env thắng giá trị đã lưu
    delete CH.password;   // bản cũ có mật khẩu đăng nhập; giờ không dùng nữa
    if (!CH.woocommerce?.secret) CH.woocommerce = { secret: crypto.randomBytes(18).toString("base64url") };
    if (env.SHEET_SECRET) CH.sheetSecret = env.SHEET_SECRET;
    if (!CH.sheetSecret) CH.sheetSecret = crypto.randomBytes(18).toString("base64url");
    // Khoá riêng cho Sheet đăng bài: không dùng chung sheetSecret vì người soạn bài không được biết.
    if (!CH.postSheetSecret) CH.postSheetSecret = crypto.randomBytes(18).toString("base64url");
    if (!CH.ownerCode) CH.ownerCode = "CHU-" + crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    this.cfg = CH;
    this.patch({});
  }

  get(): ChatHubConfig { return this.cfg; }

  patch(partial: Record<string, unknown>): void {
    const next = { ...this.cfg, ...partial };
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(mapSecrets(next, sealOnce), null, 2), { mode: 0o600, flush: true });
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + ".bak");
    fs.renameSync(tmp, this.file);
    this.cfg = next;
  }
}
