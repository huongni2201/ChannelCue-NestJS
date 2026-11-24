import crypto from "node:crypto";
import fs from "node:fs";
import type http from "node:http";

/** { vai: "chu" } hoặc { vai: "nv", id, ten, boPhan } — hình dạng cũ, giao diện và `permissionsOf` đang dùng. */
export interface Session { vai: "chu" | "nv"; id?: string; ten?: string; boPhan?: string }
export type StaffLookup = (id: string) => { id: string; name: string; department?: string } | undefined;

const LOCAL_SOCKET = /^(::1|127\.|::ffff:127\.)/;
type RequestLike = Pick<http.IncomingMessage, "headers" | "socket">;

/** Mã phiên → session. Ghi ra đĩa để khởi động lại không đá bảng quản lý ra ngoài. */
export class SessionStore {
  private readonly sessions: Map<string, Session>;

  constructor(private readonly file: string) {
    let saved: [string, Session][] = [];
    try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* chưa có */ }
    this.sessions = new Map(saved);
  }

  private save(): void {
    try { fs.writeFileSync(this.file, JSON.stringify([...this.sessions]), { mode: 0o600 }); } catch { /* bỏ qua */ }
  }

  create(session: Session): string {
    const token = crypto.randomBytes(24).toString("base64url");
    this.sessions.set(token, session);
    this.save();
    return token;
  }

  destroy(token: string): void {
    if (this.sessions.delete(token)) this.save();
  }

  /** Đăng xuất mọi máy của một nhân viên (đổi mật khẩu). */
  destroyByStaff(staffId: string): void {
    let changed = false;
    for (const [token, session] of this.sessions) if (session.id === staffId) { this.sessions.delete(token); changed = true; }
    if (changed) this.save();
  }

  /** Người đang đăng nhập; nhân viên đã bị xoá thì phiên hết hiệu lực. */
  resolve(req: Pick<http.IncomingMessage, "headers">, staffLookup: StaffLookup): Session | null {
    const m = /(?:^|;\s*)phien=([a-zA-Z0-9_-]+)/.exec(req.headers.cookie || "") || /^([a-zA-Z0-9_-]{20,})$/.exec(String(req.headers["x-phien"] || ""));
    const session = m && this.sessions.get(m[1]);
    if (!session) return null;
    if (session.vai === "chu") return session;
    const staff = staffLookup(session.id!);
    if (!staff) { this.destroy(m[1]); return null; }
    return { vai: "nv", id: staff.id, ten: staff.name, boPhan: staff.department || "" };
  }
}

/** Chặn dò mật khẩu: 10 lần sai trong 15 phút thì khoá IP đó. */
export class LoginThrottle {
  private readonly failures = new Map<string, number>();

  tooMany(ip: string): boolean { return (this.failures.get(ip) || 0) >= 10; }

  fail(ip: string): void {
    this.failures.set(ip, (this.failures.get(ip) || 0) + 1);
    setTimeout(() => this.failures.delete(ip), 15 * 60e3).unref();
  }
}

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

/** Nhân viên chỉ dùng Hộp thư: không xem cấu hình, khoá API, tài liệu, nhật ký. */
export function staffMayAccess(path: string): boolean {
  return path === "/api/status" || path.startsWith("/api/inbox") || /^\/api\/erp\/(doi|ghi|dem|toi)$/.test(path);
}
