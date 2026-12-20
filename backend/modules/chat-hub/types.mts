// Kiểu dữ liệu lõi của Chat Hub. Tên khoá tiếng Việt giữ nguyên vì đó là dạng đã lưu trong SQLite/ERP.
import type { DripRule } from "./domain/drip.mjs";
import type { BusinessProfile } from "./domain/business-profile.mjs";

export interface ChatHubConfig {
  enabled: boolean;
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  fallbackModel: string;
  timeoutSeconds: number;
  maxOutputTokens: number;
  persona: string;
  tags: { id: string; name: string; color: string; keywords?: string }[];
  templates: { shortcut: string; text: string }[];
  drip: DripRule[];
  /** Ngành và từ khoá nghiên cứu của doanh nghiệp; thiếu thì không chạy nghiên cứu thị trường. */
  businessProfile?: BusinessProfile | null;
  staff?: { id: string; name?: string; department?: unknown }[];
  autoAssign?: boolean;
  driveFolder?: string;
  sheets?: { link: string; loai: string; loi?: string }[];
  /** Phần còn lại (kênh, mật khẩu, token…) chưa gõ kiểu. */
  [key: string]: any;
}

export interface Product { id: string; ma: string; ten: string; dvt: string; nhom: string; giaVon: number; giaBan: number; ton: number; tonMin: number; tao: number; sua: number }
export interface OrderLine { spId: string; ten: string; sl: number; gia: number; giaVon: number }
export interface Order {
  id: string; so: string; ngay: string; lienHeId: string; tenKhach: string; sdt: string; dong: OrderLine[]; giam: number; phiShip: number;
  thanhToan: string; daThu: number; trangThai: "cho" | "xong" | "huy"; ghiChu: string; tao: number;
}
/** Việc trong kho `congViec`; báo cáo thị trường là việc có `thiTruong: true`. */
export interface Task { id: string; ten: string; moTa?: string; nguoiId?: string; tt: string; tao?: number; thiTruong?: boolean; daChia?: number; [key: string]: unknown }
export type MarketReport = Task & { thiTruong: true };
