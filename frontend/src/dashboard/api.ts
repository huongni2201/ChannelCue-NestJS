import { createHttp, type Method } from "../shared/lib/http.ts";
import { getFieldId } from "../shared/lib/field.ts";

const social = createHttp({});

/** JSON call to the Social API. Throws Error(message) with the server's `error` field, or "HTTP <status>". */
const writing = new Map<string, { body: string; run: Promise<unknown> }>();
const DOUBLE_CLICK_MS = 800;
export const api = <T = any>(method: Method, path: string, body?: unknown): Promise<T> => {
  if (method === "GET") return social.json<T>(method, path, body);
  // Nhấp đúp hay Enter hai lần không tạo hai bản ghi: lệnh ghi y hệt vừa gửi thì dùng chung kết quả.
  // Chỉ nhớ lệnh cuối của mỗi đường dẫn: Dừng → Bật → Dừng là ba lệnh, không được nuốt lệnh Dừng sau.
  const key = `${getFieldId()} ${method} ${path}`, payload = JSON.stringify(body) ?? "";
  const last = writing.get(key);
  if (last?.body === payload) return last.run as Promise<T>;
  const entry = { body: payload, run: social.json<T>(method, path, body) };
  writing.set(key, entry);
  const forget = () => { if (writing.get(key) === entry) writing.delete(key); };
  // Mở phiên đăng nhập chỉ gộp khi còn đang gửi: người dùng thử lại ngay sau lỗi phải được một cửa sổ mới.
  const linger = path === "/api/login-sessions" ? 0 : DOUBLE_CLICK_MS;
  entry.run.then(() => setTimeout(forget, linger), forget);
  return entry.run;
};

/** Same-origin binary download (media attachments). */
export const apiBlob = social.blob;
/** Gửi tệp thô, không qua base64 (video dài). */
export const apiUpload = social.upload;
export const get = social.get;
