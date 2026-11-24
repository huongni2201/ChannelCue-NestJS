import type { CauHinh, TrangFb, TrangThai } from "./types";

// Bản nháp của form Kết nối + Cách trả lời: các ô nhập giữ dạng chuỗi/boolean, `toConfig` đổi về đúng dạng /api/cau-hinh.
export interface Draft {
  bat: boolean; khoa: string; model: string; vaiTro: string; toiDaRa: string; modelDuPhong: string; hanGiay: string;
  gio: string; ngoaiGio: string; khiLoi: string; chuyenChu: boolean; cauCho: string; hoiNhanh: string;
  zaloNhom: boolean; zaloTen: string;
  oaApp: string; oaSecret: string; oaWhSecret: string; oaRefresh: string; oaXtNoiDung: string; oaXtTen: string;
  fbSecret: string; trang: TrangFb[];
  tgToken: string; tgNhom: boolean; tgTen: string;
  webTen: string; webMau: string; webChao: string;
}
export type DraftStr = { [K in keyof Draft]: Draft[K] extends string ? K : never }[keyof Draft];
export type DraftBool = { [K in keyof Draft]: Draft[K] extends boolean ? K : never }[keyof Draft];

export const fromConfig = (c: CauHinh): Draft => ({
  bat: c.bat, khoa: c.khoa, model: c.model, vaiTro: c.vaiTro, toiDaRa: String(c.toiDaRa), modelDuPhong: c.modelDuPhong || "", hanGiay: String(c.hanGiay || 12),
  gio: c.gio, ngoaiGio: c.ngoaiGio, khiLoi: c.khiLoi, chuyenChu: !!c.chuyenChu, cauCho: c.cauCho || "",
  hoiNhanh: (c.hoiNhanh || []).map((h) => `${h.khi} => ${h.tra}`).join("\n"),
  zaloNhom: c.zalo.traLoiNhom, zaloTen: c.zalo.tenGoi,
  oaApp: c.zaloOA.appId || "", oaSecret: c.zaloOA.secretKey || "", oaWhSecret: c.zaloOA.oaSecretKey || "", oaRefresh: c.zaloOA.refreshToken || "",
  oaXtNoiDung: c.zaloOA.xacThucNoiDung || "", oaXtTen: c.zaloOA.xacThucTen || "",
  fbSecret: c.facebook.appSecret || "", trang: (c.facebook.trang || []).map((t) => ({ ...t })),
  tgToken: c.telegram.token, tgNhom: c.telegram.traLoiNhom, tgTen: c.telegram.tenGoi,
  webTen: c.web?.ten || "", webMau: c.web?.mau || "#2f9e44", webChao: c.web?.chao || "",
});

export const toConfig = (d: Draft, tt: TrangThai | null) => ({
  bat: d.bat, khoa: d.khoa, model: d.model, vaiTro: d.vaiTro, toiDaRa: +d.toiDaRa, modelDuPhong: d.modelDuPhong, hanGiay: +d.hanGiay,
  gio: d.gio, ngoaiGio: d.ngoaiGio, khiLoi: d.khiLoi, chuyenChu: d.chuyenChu, cauCho: d.cauCho,
  hoiNhanh: d.hoiNhanh.split("\n").map((l) => l.split("=>")).filter((x) => x.length === 2).map(([k, v]) => ({ khi: k.trim(), tra: v.trim() })),
  boQua: tt?.cauHinh?.boQua || [],
  zalo: { traLoiNhom: d.zaloNhom, tenGoi: d.zaloTen },
  zaloOA: { appId: d.oaApp, secretKey: d.oaSecret, oaSecretKey: d.oaWhSecret, refreshToken: d.oaRefresh, xacThucNoiDung: d.oaXtNoiDung, xacThucTen: d.oaXtTen },
  facebook: { appSecret: d.fbSecret, trang: d.trang },
  telegram: { token: d.tgToken, traLoiNhom: d.tgNhom, tenGoi: d.tgTen },
  web: { ten: d.webTen, mau: d.webMau, chao: d.webChao },
});
