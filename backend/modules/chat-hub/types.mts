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

/** Việc trong kho `tasks`; báo cáo thị trường là việc có `marketResearch: true`. */
export interface Task { id: string; name: string; description?: string; assigneeId?: string; status: string; createdAt?: number; marketResearch?: boolean; assigned?: number; [key: string]: unknown }
