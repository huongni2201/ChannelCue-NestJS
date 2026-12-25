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
  sheets?: { link: string; kind: string }[];
  /** Phần còn lại (kênh, mật khẩu, token…) chưa gõ kiểu. */
  [key: string]: any;
}

export interface Product { id: string; code: string; name: string; unit: string; group: string; costPrice: number; salePrice: number; stock: number | null; minStock: number; createdAt: number; updatedAt: number }
export interface OrderLine { productId: string; name: string; quantity: number; price: number; costPrice: number }
export interface Order {
  id: string; count: string; date: string; contactId: string; customerName: string; phoneNumber: string; lines: OrderLine[]; discount: number; shippingFee: number;
  payment: string; collected: number; status: "pending" | "completed" | "cancelled"; note: string; createdAt: number;
}
/** Việc trong kho `congViec`; báo cáo thị trường là việc có `thiTruong: true`. */
export interface Task { id: string; name: string; description?: string; assigneeId?: string; status: string; createdAt?: number; marketResearch?: boolean; assigned?: number; [key: string]: unknown }
