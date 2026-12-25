import type http from "node:http";
import { isForwarded } from "../../../infrastructure/net-guard.js";

/** Không còn đăng nhập hay phân vai: mọi request tới được (không qua đường hầm) đều là chủ máy. */
export interface Session { role: "owner" }

const LOCAL_SOCKET = /^(::1|127\.|::ffff:127\.)/;
type RequestLike = Pick<http.IncomingMessage, "headers" | "socket">;

// Sau proxy chạy cùng máy, socket luôn là 127.0.0.1 → đếm sai mật khẩu theo IP thật, không thì
// một người đoán bừa khoá luôn cả chủ. Chỉ tin header khi kết nối đến từ chính máy này.
export function realIp(req: RequestLike): string {
  const ip = req.socket.remoteAddress || "";
  if (!LOCAL_SOCKET.test(ip)) return ip;
  // x-forwarded-for lấy phần CUỐI (do proxy gần nhất thêm vào) — phần đầu là khách tự gửi, giả được.
  // Đứng đầu vì Cloudflare, Caddy, Nginx, ngrok đều ghi IP thật vào cuối; hai header kia khách gửi giả được qua proxy không xoá chúng.
  // shortcut: chuỗi hai proxy (Cloudflare → Caddy) sẽ thấy IP của proxy ngoài; thêm cấu hình header tin cậy khi cần.
  const h = String(req.headers["x-forwarded-for"] || "").split(",").pop()?.trim() || req.headers["cf-connecting-ip"] || req.headers["x-real-ip"];
  return String(h || ip).trim();
}

// Có header chuyển tiếp = truy cập từ Internet (đường hầm, proxy tên miền riêng), không phải máy này.
export function viaTunnel(req: Pick<http.IncomingMessage, "headers">): boolean {
  return isForwarded(req.headers);
}

