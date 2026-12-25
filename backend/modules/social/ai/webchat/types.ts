import type { Page } from "playwright-core";

/** Một trang web chat AI: mở chat mới, gửi lệnh, đọc phản hồi. Selector sống trong từng driver. */
export interface WebChatDriver {
  url: string;
  newChat(page: Page): Promise<void>;
  /** `beforeSubmit`: chạy ngay trước thao tác gửi; có nó thì đính kèm hỏng cũng ném lỗi thay vì gửi thiếu tệp. */
  send(page: Page, prompt: string, opts?: { files?: string[]; beforeSubmit?: () => Promise<void> }): Promise<void>;
  readReply(page: Page, opts?: { timeoutMs?: number }): Promise<string>;
  /** Chờ ảnh/video AI vừa tạo trong câu trả lời cuối và tải về. */
  readMedia(page: Page, kind: MediaKind): Promise<Media>;
}

export type MediaKind = "image" | "video";
export interface Media { buf: Buffer; type: string }

/** Một trình duyệt đã đăng nhập; mỗi tab (page) chạy một chat riêng. */
export interface WebChatSession {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

/** Driver ném khi gặp giới hạn tốc độ / bị chặn: các tab khác ngừng lấy việc mới. */
export class RateLimitError extends Error {}

export interface RewriteJob { key: string; text: string }
export type RewriteOutcome = { key: string; ok: true; text: string; note?: string } | { key: string; ok: false; error: string };
