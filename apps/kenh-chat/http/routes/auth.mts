import crypto from "node:crypto";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { verifyPassword } from "../../lib/password.mjs";

export function registerAuthRoutes(router: Router, svc: Pick<AppServices, "config" | "sessions" | "throttle" | "DASHBOARD_ORIGINS">) {
  const { config, sessions, throttle, DASHBOARD_ORIGINS } = svc;

  // Bảng quản lý mở trên CHÍNH máy chạy Kênh Chat: tự nối quyền chủ, không hỏi mật khẩu.
  // Chỉ nhận khi socket là máy này, không qua đường hầm/proxy và trang gọi nằm trong KENH_BANG —
  // trang web lạ trên máy này không có Origin hợp lệ, máy khác trong mạng phải đăng nhập.
  router.add("POST", "/api/tu-noi", "public", (ctx) => {
    const goc = ctx.req.headers.origin;
    const ip = ctx.req.socket.remoteAddress || "";
    if (ctx.viaTunnel || !/^(::1|127\.|::ffff:127\.)/.test(ip) || !goc || !DASHBOARD_ORIGINS.has(goc)) return ctx.json(403, { loi: "Chỉ tự nối khi mở trên chính máy chạy Kênh Chat." });
    return ctx.json(200, { phien: sessions.create({ vai: "chu" }), vai: "chu", ten: "Chủ" });
  });

  router.add("POST", "/api/dang-nhap", "public", async (ctx) => {
    const { req, res } = ctx;
    const goc = req.headers.origin;
    const ip = ctx.realIp;
    if (throttle.tooMany(ip)) return ctx.json(429, { loi: "Sai quá nhiều lần, chờ 15 phút." });
    const { matKhau } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const a = Buffer.from(String(matKhau || "")), b = Buffer.from(config.get().matKhau);
    const isOwner = a.length === b.length && crypto.timingSafeEqual(a, b);
    const nv = isOwner ? null : (config.get().nhanVien || []).find((x) => verifyPassword(matKhau, x.mk));
    if (!isOwner && !nv) {
      throttle.fail(ip);
      return ctx.json(401, { loi: "Sai mật khẩu." });
    }
    const ma = sessions.create(isOwner ? { vai: "chu" } : { vai: "nv", id: nv.id });
    res.writeHead(200, { "Set-Cookie": `phien=${ma}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`, "Content-Type": "application/json" });
    // Bảng quản lý (khác cổng) không đọc được cookie HttpOnly → nhận mã phiên để gửi qua X-Phien.
    return res.end(goc && DASHBOARD_ORIGINS.has(goc) ? JSON.stringify({ phien: ma, vai: isOwner ? "chu" : "nv", ten: isOwner ? "Chủ" : nv.ten, boPhan: isOwner ? "" : nv.boPhan || "" }) : "{}");
  });

  router.add("POST", "/api/dang-xuat", "any-session", (ctx) => {
    const m = /(?:^|;\s*)phien=([a-zA-Z0-9_-]+)/.exec(ctx.req.headers.cookie || "");
    if (m) sessions.destroy(m[1]);
    ctx.res.writeHead(200, { "Set-Cookie": "phien=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0", "Content-Type": "application/json" });
    return ctx.res.end("{}");
  });
}
