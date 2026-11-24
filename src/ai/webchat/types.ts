import type { Page } from "playwright-core";

/** Một trang web chat AI: mở chat mới, gửi lệnh, đọc phản hồi. Selector sống trong từng driver. */
export interface WebChatDriver {
  url: string;
  newChat(page: Page): Promise<void>;
  send(page: Page, prompt: string): Promise<void>;
  readReply(page: Page): Promise<string>;
}

/** Một trình duyệt đã đăng nhập; mỗi tab (page) chạy một chat riêng. */
export interface WebChatSession {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

/** Driver ném khi gặp giới hạn tốc độ / bị chặn: các tab khác ngừng lấy việc mới. */
export class RateLimitError extends Error {}

export interface RewriteJob { key: string; text: string }
export type RewriteOutcome = { key: string; ok: true; text: string } | { key: string; ok: false; error: string };
