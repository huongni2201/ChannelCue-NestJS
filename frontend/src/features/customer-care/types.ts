export interface OutreachItem {
  id: string; status: string; author?: string; phone?: string; groupName?: string; snippet?: string; text: string;
  draftedAt?: string; createdAt?: string; sentAt?: string; error?: string; source?: string; model?: string;
  accountId?: string; profileUrl?: string; postUrl?: string; threadUrl?: string;
}
export interface OutreachSettings {
  hourly: number; daily: number; perRun: number; autoSend: boolean; requirePhone: boolean; useAi: boolean; templateOverride?: string; customTemplates?: string[];
}
interface OutreachStats { total?: number; draft?: number; approved?: number; sent?: number; leftToday: number; sentToday?: number; variantCount?: number }
export interface OutreachData { items: OutreachItem[]; stats: OutreachStats; settings: OutreachSettings }

export const STATUS_LABEL: Record<string, string> = { draft: "Nháp", approved: "Chờ gửi", sending: "Đang gửi", sent: "Đã gửi", failed: "Lỗi", skipped: "Bỏ qua" };
export const STATUS_ORDER = ["draft", "approved", "sending", "sent", "failed", "skipped"];
