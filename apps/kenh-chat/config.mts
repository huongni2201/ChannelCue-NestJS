import crypto from "node:crypto";
import fs from "node:fs";

export const DEFAULT_CONFIG = {
  bat: true,
  coSo: "https://revidapi.com",
  khoa: "",
  model: "deepseek-v4-flash",
  modelDuPhong: "kimi-k3",   // nguồn chính trễ quá hanGiay thì thử model này
  hanGiay: 12,
  toiDaRa: 800,   // model có suy nghĩ ăn ~300 token trước khi ra chữ
  vaiTro: "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.",
  gio: "",
  ngoaiGio: "",
  khiLoi: "",
  hoiNhanh: [],
  // Thẻ khách [{id, ten, mau}] và câu trả lời mẫu [{tat, chu}] — nhân viên dùng chung, chủ shop sửa.
  the: [
    { id: "t1", ten: "Khách mới", mau: "#1c7ed6" }, { id: "t2", ten: "Đang tư vấn", mau: "#f08c00" },
    { id: "t3", ten: "Đã chốt đơn", mau: "#2f9e44" }, { id: "t4", ten: "Khách sỉ", mau: "#7048e8", tu: "giá sỉ, lấy sỉ, mua sỉ, mua buôn, bán buôn, giá buôn, đại lý, số lượng lớn" },
    { id: "t5", ten: "Khiếu nại", mau: "#e03131", tu: "khiếu nại, hoàn tiền, trả hàng, hàng lỗi, bị hỏng, lừa đảo" },
  ],
  mau: [
    { tat: "chao", chu: "Dạ em chào anh/chị, em có thể hỗ trợ gì cho mình ạ?" },
    { tat: "sdt", chu: "Anh/chị cho em xin số điện thoại và địa chỉ nhận hàng để em lên đơn ạ." },
    { tat: "camon", chu: "Dạ em cảm ơn anh/chị đã ủng hộ shop ạ!" },
  ],
  // Câu bot không trả lời được → hỏi chủ qua Zalo/Telegram cá nhân (baoChu), chủ gõ "#số nội dung" để trả khách.
  chuyenChu: false,
  cauCho: "",
  botImKhiGiao: false,
  boQua: [],
  zalo: { traLoiNhom: false, tenGoi: "" },
  zaloOA: {},
  facebook: { maXacMinh: crypto.randomBytes(12).toString("hex"), trang: [] },
  telegram: { token: "", traLoiNhom: false, tenGoi: "" },
  web: { ten: "Tư vấn", mau: "#2f9e44", chao: "Dạ em chào anh/chị, em có thể giúp gì ạ?" },
  matKhau: "",
};


function maskSecret(s) { return s ? "••••" + String(s).slice(-4) : ""; }
export function publicConfig(CH) {
  return {
    ...CH, matKhau: undefined, khoa: maskSecret(CH.khoa), nhanVien: (CH.nhanVien || []).map(({ id, ten: name, boPhan }) => ({ id, ten: name, boPhan })),
    zaloOA: { ...CH.zaloOA, secretKey: maskSecret(CH.zaloOA?.secretKey), oaSecretKey: maskSecret(CH.zaloOA?.oaSecretKey), accessToken: maskSecret(CH.zaloOA?.accessToken), refreshToken: maskSecret(CH.zaloOA?.refreshToken) },
    facebook: { ...CH.facebook, appSecret: maskSecret(CH.facebook?.appSecret), trang: (CH.facebook?.trang || []).map((t) => ({ ...t, token: maskSecret(t.token) })) },
    telegram: { ...CH.telegram, token: maskSecret(CH.telegram?.token) },
    dangBai: undefined,   // token kênh đăng chỉ đi qua /api/kenh-dang (đã bỏ bí mật)
    web: { ...DEFAULT_CONFIG.web, ...CH.web },
  };
}
// Ô nào khách để nguyên "••••xxxx" thì giữ giá trị cũ.
export const keepIfMasked = (moi, cu) => (typeof moi === "string" && moi.startsWith("••••") ? cu : moi);

/** Cấu hình nằm trong cau-hinh.json (chmod 0600, ghi atomic). Khóa giữ nguyên tiếng Việt vì file/giao diện đã dùng. */
export class ConfigStore {
  private cfg: Record<string, any>;

  constructor(private readonly file: string, env: NodeJS.ProcessEnv) {
    const CH: Record<string, any> = { ...DEFAULT_CONFIG, ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}) };
    if (env.REVIDAPI_KEY && !CH.khoa) CH.khoa = env.REVIDAPI_KEY;
    if (env.MAT_KHAU) CH.matKhau = env.MAT_KHAU;
    if (!CH.matKhau) CH.matKhau = crypto.randomBytes(9).toString("base64url");
    if (!CH.woocommerce?.biMat) CH.woocommerce = { biMat: crypto.randomBytes(18).toString("base64url") };
    if (!CH.sheetBiMat) CH.sheetBiMat = crypto.randomBytes(18).toString("base64url");
    if (!CH.maChu) CH.maChu = "CHU-" + crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    // Bản cũ đặt tên miền bằng WEBHOOK_GOC trong service — chuyển vào cấu hình để trang quản trị sửa được.
    if (CH.tenMien === undefined) CH.tenMien = /^https:\/\/([^/]+)/.exec(env.WEBHOOK_GOC || "")?.[1] || "";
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
