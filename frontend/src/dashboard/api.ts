import { createHttp, type Method } from "../shared/lib/http.ts";

const social = createHttp({ errorField: "error" });

/** JSON call to the Social API. Throws Error(message) with the server's `error` field, or "HTTP <status>". */
const writing = new Map<string, Promise<unknown>>();
const DOUBLE_CLICK_MS = 800;
export const api = <T = any>(method: Method, path: string, body?: unknown): Promise<T> => {
  if (method === "GET") return social.json<T>(method, path, body);
  // Nhấp đúp hay Enter hai lần không tạo hai bản ghi: lệnh ghi y hệt vừa gửi thì dùng chung kết quả.
  const key = `${method} ${path} ${JSON.stringify(body) ?? ""}`;
  let run = writing.get(key) as Promise<T> | undefined;
  if (!run) {
    run = social.json<T>(method, path, body);
    writing.set(key, run);
    // Mở phiên đăng nhập chỉ gộp khi còn đang gửi: người dùng thử lại ngay sau lỗi phải được một cửa sổ mới.
    const linger = path === "/api/login-sessions" ? 0 : DOUBLE_CLICK_MS;
    run.then(() => setTimeout(() => writing.delete(key), linger), () => writing.delete(key));
  }
  return run;
};

/** Same-origin binary download (media attachments). */
export const apiBlob = social.blob;
export const get = social.get;
