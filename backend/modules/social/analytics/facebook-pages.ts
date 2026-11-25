import fs from "node:fs";
import path from "node:path";
import { BACKEND_DIR } from "../../../infrastructure/store.js";

export type FacebookPage = { id: string; name: string; token: string };

const defaultFile = () => path.join(process.env.KENH_DATA || path.join(BACKEND_DIR, "modules", "chat-hub", "data"), "cau-hinh.json");

/** Page đã nối trong Kênh Chat (chỉ đọc file cấu hình của chat-hub). File thiếu hoặc hỏng → rỗng. Token chỉ dùng ở máy chủ. */
export function listFacebookPages(file: string = defaultFile()): FacebookPage[] {
  try {
    const pages = JSON.parse(fs.readFileSync(file, "utf8"))?.facebook?.pages;
    return (Array.isArray(pages) ? pages : [])
      .filter((p) => p?.id && p?.token)
      .map((p) => ({ id: String(p.id), name: String(p.name || p.ten || p.id), token: String(p.token) }));
  } catch {
    return [];
  }
}

/** Bản an toàn để trả ra giao diện: không có token. */
export const publicPages = (pages: FacebookPage[]): { id: string; name: string }[] => pages.map(({ id, name }) => ({ id, name }));
