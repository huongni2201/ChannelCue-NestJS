import crypto from "node:crypto";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { verifyPassword } from "../../lib/password.mjs";

export function registerAuthRoutes(router: Router, svc: Pick<AppServices, "config" | "sessions" | "throttle" | "DASHBOARD_ORIGINS">) {
  const { config, sessions, throttle, DASHBOARD_ORIGINS } = svc;

  // Bảng quản lý mở trên CHÍNH máy chạy Kênh Chat: tự nối quyền chủ, không hỏi mật khẩu.
  // Chỉ nhận khi socket là máy này, không qua đường hầm/proxy và trang gọi nằm trong KENH_BANG —
  // trang web lạ trên máy này không có Origin hợp lệ, máy khác trong mạng phải đăng nhập.
  router.add("POST", "/api/auto-login", "public", (ctx) => {
    const origin = ctx.req.headers.origin;
    const ip = ctx.req.socket.remoteAddress || "";
    if (ctx.viaTunnel || !/^(::1|127\.|::ffff:127\.)/.test(ip) || !origin || !DASHBOARD_ORIGINS.has(origin)) return ctx.json(403, { loi: "Chỉ tự nối khi mở trên chính máy chạy Kênh Chat." });
    return ctx.json(200, { phien: sessions.create({ vai: "chu" }), vai: "chu", ten: "Chủ" });
  });

  router.add("POST", "/api/login", "public", async (ctx) => {
    const { req, res } = ctx;
    const origin = req.headers.origin;
    const ip = ctx.realIp;
    if (throttle.tooMany(ip)) return ctx.json(429, { loi: "Sai quá nhiều lần, chờ 15 phút." });
    const body = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const password = body.password ?? body.matKhau;   // matKhau: bảng quản lý cũ vẫn gửi tên này
    const given = Buffer.from(String(password || "")), expected = Buffer.from(config.get().password);
    const isOwner = given.length === expected.length && crypto.timingSafeEqual(given, expected);
    const staffMember = isOwner ? null : (config.get().staff || []).find((x) => verifyPassword(password, x.passwordHash));
    if (!isOwner && !staffMember) {
      throttle.fail(ip);
      return ctx.json(401, { loi: "Sai mật khẩu." });
    }
    const token = sessions.create(isOwner ? { vai: "chu" } : { vai: "nv", id: staffMember.id });
    res.writeHead(200, { "Set-Cookie": `phien=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`, "Content-Type": "application/json" });
    // Bảng quản lý (khác cổng) không đọc được cookie HttpOnly → nhận mã phiên để gửi qua X-Phien.
    return res.end(origin && DASHBOARD_ORIGINS.has(origin) ? JSON.stringify({ phien: token, vai: isOwner ? "chu" : "nv", ten: isOwner ? "Chủ" : staffMember.name, boPhan: isOwner ? "" : staffMember.department || "" }) : "{}");
  });

  router.add("POST", "/api/logout", "any-session", (ctx) => {
    const cookie = /(?:^|;\s*)phien=([a-zA-Z0-9_-]+)/.exec(ctx.req.headers.cookie || "");
    if (cookie) sessions.destroy(cookie[1]);
    ctx.res.writeHead(200, { "Set-Cookie": "phien=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0", "Content-Type": "application/json" });
    return ctx.res.end("{}");
  });
}
