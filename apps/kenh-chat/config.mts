import crypto from "node:crypto";
import fs from "node:fs";

export const DEFAULT_CONFIG = {
  enabled: true,
  apiBaseUrl: "https://revidapi.com",
  apiKey: "",
  model: "deepseek-v4-flash",
  fallbackModel: "kimi-k3",   // nguồn chính trễ quá timeoutSeconds thì thử model này
  timeoutSeconds: 12,
  maxOutputTokens: 800,   // model có suy nghĩ ăn ~300 token trước khi ra chữ
  persona: "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.",
  activeHours: "",
  afterHoursReply: "",
  onErrorReply: "",
  quickReplies: [],
  // Thẻ khách [{id, name, color, keywords}] và câu trả lời mẫu [{shortcut, text}] — nhân viên dùng chung, chủ shop sửa.
  tags: [
    { id: "t1", name: "Khách mới", color: "#1c7ed6" }, { id: "t2", name: "Đang tư vấn", color: "#f08c00" },
    { id: "t3", name: "Đã chốt đơn", color: "#2f9e44" }, { id: "t4", name: "Khách sỉ", color: "#7048e8", keywords: "giá sỉ, lấy sỉ, mua sỉ, mua buôn, bán buôn, giá buôn, đại lý, số lượng lớn" },
    { id: "t5", name: "Khiếu nại", color: "#e03131", keywords: "khiếu nại, hoàn tiền, trả hàng, hàng lỗi, bị hỏng, lừa đảo" },
  ],
  templates: [
    { shortcut: "chao", text: "Dạ em chào anh/chị, em có thể hỗ trợ gì cho mình ạ?" },
    { shortcut: "sdt", text: "Anh/chị cho em xin số điện thoại và địa chỉ nhận hàng để em lên đơn ạ." },
    { shortcut: "camon", text: "Dạ em cảm ơn anh/chị đã ủng hộ shop ạ!" },
  ],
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
  password: "",
};

// Khóa cũ (tiếng Việt) → mới. Áp dụng một lần khi đọc cau-hinh.json; khóa mới đã có thì giữ, không ghi đè.
const ROOT_KEYS = { bat: "enabled", coSo: "apiBaseUrl", khoa: "apiKey", modelDuPhong: "fallbackModel", hanGiay: "timeoutSeconds", toiDaRa: "maxOutputTokens",
  vaiTro: "persona", gio: "activeHours", ngoaiGio: "afterHoursReply", khiLoi: "onErrorReply", hoiNhanh: "quickReplies", the: "tags", mau: "templates",
  chuyenChu: "askOwnerWhenUnsure", cauCho: "waitingReply", botImKhiGiao: "botSilentWhenAssigned", boQua: "ignoreList", matKhau: "password", nhanVien: "staff",
  sheetBiMat: "sheetSecret", maChu: "ownerCode", tenMien: "customDomain", baoChu: "ownerChannel", nvKenh: "staffChannels", chiaTuDong: "autoAssign", driveThuMuc: "driveFolder" };
const NESTED_KEYS = {
  zalo: { traLoiNhom: "replyInGroups", tenGoi: "mentionName" },
  telegram: { traLoiNhom: "replyInGroups", tenGoi: "mentionName" },
  zaloOA: { xacThucNoiDung: "verifyContent", xacThucTen: "verifyFileName", lamMoiLuc: "refreshedAt" },
  facebook: { maXacMinh: "verifyToken", trang: "pages" },
  web: { ten: "name", mau: "color", chao: "greeting" },
  woocommerce: { biMat: "secret" },
};
const ITEM_KEYS = {
  quickReplies: { khi: "when", tra: "reply" },
  tags: { ten: "name", mau: "color", tu: "keywords" },
  templates: { tat: "shortcut", chu: "text" },
  staff: { ten: "name", boPhan: "department", mk: "passwordHash" },
};
const CONTACT_KEYS = { kenh: "channel", ma: "contactId", ten: "name", luc: "linkedAt" };

const renameKeys = (obj, map) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return obj;
  const out = { ...obj };
  for (const [from, to] of Object.entries(map)) if (from in out) { if (!(to in out)) out[to] = out[from]; delete out[from]; }
  return out;
};

/** Đổi khóa cấu hình tiếng Việt cũ sang tiếng Anh. Trả bản mới; `changed` cho biết có gì phải ghi lại. */
export function migrateLegacyConfig(raw: Record<string, any>): { config: Record<string, any>; changed: boolean } {
  const before = JSON.stringify(raw);
  const c = renameKeys(raw, ROOT_KEYS);
  for (const [section, map] of Object.entries(NESTED_KEYS)) if (c[section]) c[section] = renameKeys(c[section], map);
  for (const [list, map] of Object.entries(ITEM_KEYS)) if (Array.isArray(c[list])) c[list] = c[list].map((item) => renameKeys(item, map));
  if (Array.isArray(c.facebook?.pages)) c.facebook = { ...c.facebook, pages: c.facebook.pages.map((p) => renameKeys(p, { ten: "name" })) };
  if (c.ownerChannel) c.ownerChannel = renameKeys(c.ownerChannel, CONTACT_KEYS);
  if (c.staffChannels) c.staffChannels = Object.fromEntries(Object.entries(c.staffChannels).map(([id, v]) => [id, renameKeys(v, CONTACT_KEYS)]));
  return { config: c, changed: JSON.stringify(c) !== before };
}

function maskSecret(s) { return s ? "••••" + String(s).slice(-4) : ""; }
export function publicConfig(CH) {
  return {
    ...CH, password: undefined, apiKey: maskSecret(CH.apiKey), staff: (CH.staff || []).map(({ id, name, department }) => ({ id, name, department })),
    zaloOA: { ...CH.zaloOA, secretKey: maskSecret(CH.zaloOA?.secretKey), oaSecretKey: maskSecret(CH.zaloOA?.oaSecretKey), accessToken: maskSecret(CH.zaloOA?.accessToken), refreshToken: maskSecret(CH.zaloOA?.refreshToken) },
    facebook: { ...CH.facebook, appSecret: maskSecret(CH.facebook?.appSecret), pages: (CH.facebook?.pages || []).map((t) => ({ ...t, token: maskSecret(t.token) })) },
    telegram: { ...CH.telegram, token: maskSecret(CH.telegram?.token) },
    dangBai: undefined,   // token kênh đăng chỉ đi qua /api/kenh-dang (đã bỏ bí mật)
    web: { ...DEFAULT_CONFIG.web, ...CH.web },
  };
}
// Ô nào khách để nguyên "••••xxxx" thì giữ giá trị cũ.
export const keepIfMasked = (incoming, current) => (typeof incoming === "string" && incoming.startsWith("••••") ? current : incoming);

/** Cấu hình nằm trong cau-hinh.json (chmod 0600, ghi atomic). Tên tệp giữ nguyên; khóa bên trong là tiếng Anh, khóa cũ tự được đổi. */
export class ConfigStore {
  private cfg: Record<string, any>;

  constructor(private readonly file: string, env: NodeJS.ProcessEnv) {
    const stored = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    const { config: migrated, changed } = migrateLegacyConfig(stored);
    // Giữ bản gốc một lần để quay lại được nếu cần.
    if (changed && !fs.existsSync(file + ".bak-vi")) fs.copyFileSync(file, file + ".bak-vi");
    const CH: Record<string, any> = { ...DEFAULT_CONFIG, ...migrated };
    if (env.REVIDAPI_KEY && !CH.apiKey) CH.apiKey = env.REVIDAPI_KEY;
    if (env.MAT_KHAU) CH.password = env.MAT_KHAU;
    if (!CH.password) CH.password = crypto.randomBytes(9).toString("base64url");
    if (!CH.woocommerce?.secret) CH.woocommerce = { secret: crypto.randomBytes(18).toString("base64url") };
    if (!CH.sheetSecret) CH.sheetSecret = crypto.randomBytes(18).toString("base64url");
    if (!CH.ownerCode) CH.ownerCode = "CHU-" + crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    // Bản cũ đặt tên miền bằng WEBHOOK_GOC trong service — chuyển vào cấu hình để trang quản trị sửa được.
    if (CH.customDomain === undefined) CH.customDomain = /^https:\/\/([^/]+)/.exec(env.WEBHOOK_GOC || "")?.[1] || "";
    this.cfg = CH;
    this.patch({});
  }

  get(): Record<string, any> { return this.cfg; }

  patch(partial: Record<string, unknown>): void {
    this.cfg = { ...this.cfg, ...partial };
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.cfg, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
