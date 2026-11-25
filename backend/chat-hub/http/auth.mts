import type http from "node:http";

/** Không còn đăng nhập: mọi request tới được (không qua đường hầm) đều là chủ máy. Giữ hình dạng cũ cho `permissionsOf` và /api/erp/toi. */
export interface Session { vai: "chu" | "nv"; id?: string; ten?: string; boPhan?: string }

const LOCAL_SOCKET = /^(::1|127\.|::ffff:127\.)/;
type RequestLike = Pick<http.IncomingMessage, "headers" | "socket">;

// Sau proxy chạy cùng máy, socket luôn là 127.0.0.1 → đếm sai mật khẩu theo IP thật, không thì
// một người đoán bừa khoá luôn cả chủ. Chỉ tin header khi kết nối đến từ chính máy này.
export function realIp(req: RequestLike): string {
  const ip = req.socket.remoteAddress || "";
  if (!LOCAL_SOCKET.test(ip)) return ip;
  // x-forwarded-for lấy phần CUỐI (do proxy gần nhất thêm vào) — phần đầu là khách tự gửi, giả được.
  const h = req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",").pop();
  return String(h || ip).trim();
}

// Request đi qua đường hầm Cloudflare luôn có header cf-connecting-ip; qua Caddy/nginx của
// tên miền riêng thì có x-forwarded-for. Cả hai đều là truy cập từ Internet, không phải máy này.
export function viaTunnel(req: Pick<http.IncomingMessage, "headers">): boolean {
  return !!(req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || req.headers["x-forwarded-for"]);
}

