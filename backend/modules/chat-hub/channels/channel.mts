// Mỗi kênh làm ba việc: nhận tin → bộ não → gửi trả lời; `send()` để nhân viên trả lời từ
// hộp thư; nhận ra khi nhân viên trả lời thẳng trên điện thoại (Zalo, Messenger) để bot
// tự im cho cuộc đó. Token của kênh nằm trong cau-hinh.json trên máy khách, không gửi AI.

/** Giá trị `loai` của tin gửi đi ("rieng" | "nhom"...) — mỗi kênh tự hiểu phần nó cần. */
export type SendKind = string;

export interface Channel {
  /** "zalo" | "zalo2" | "zalo3" | "zalo-oa" | "fb" | "telegram" | "web" — khóa lưu trong hộp thư (cột `kenh`). */
  readonly id: string;
  /** Chuỗi hiển thị trên trang quản trị ("đang chạy", "chưa nối"…). */
  readonly status: string;
  /** `byStaff`: tin do người gõ (Fanpage cần biết để chọn thẻ gửi). */
  send(threadId: string, text: string, kind?: SendKind, byStaff?: boolean): Promise<unknown>;
  /** Khởi động lại phiên đã lưu (Zalo) hoặc vòng nhận tin (Telegram). */
  start?(): void | Promise<void>;
  stop?(): void;
}

/** Kênh nhận tin qua webhook công khai (Zalo OA, Facebook Fanpage). */
export interface WebhookChannel extends Channel {
  verifySignature(body: Buffer, signature: unknown): boolean;
  handleWebhook(payload: unknown): Promise<void>;
}
