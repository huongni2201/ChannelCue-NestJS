// ChannelCue · Kênh Chat — chatbot cho Zalo cá nhân, Zalo OA, Fanpage, Telegram.
// Chạy trên VPS của khách: npm start. Trang quản trị ở cổng CONG (mặc định 8790).
import http from "node:http";
import { bootstrap } from "./bootstrap.mjs";
import { Router } from "./http/router.mjs";
import { RequestContext } from "./http/context.mjs";
import { staffMayAccess } from "./http/auth.mjs";
import { registerWebhooksRoutes } from "./http/routes/webhooks.mjs";
import { registerWebWidgetRoutes } from "./http/routes/web-widget.mjs";
import { registerStaticRoutes } from "./http/routes/static.mjs";
import { registerAuthRoutes } from "./http/routes/auth.mjs";
import { registerStatusRoutes } from "./http/routes/status.mjs";
import { registerErpRoutes } from "./http/routes/erp.mjs";
import { registerSettingsRoutes } from "./http/routes/settings.mjs";
import { registerPostChannelRoutes } from "./http/routes/post-channels.mjs";
import { registerDomainRoutes } from "./http/routes/domain.mjs";
import { registerChannelsRoutes } from "./http/routes/channels.mjs";
import { registerDocumentsRoutes } from "./http/routes/documents.mjs";
import { registerInboxRoutes } from "./http/routes/inbox.mjs";
import { registerStaffRoutes } from "./http/routes/staff.mjs";

const svc = await bootstrap();
const { config, sessions, PORT, HOST, CONFIG_FILE, DASHBOARD_ORIGINS, ADMIN_OVER_HTTPS, zaloVerifyFile, zaloVerifyMeta } = svc;

// Webhook và widget công khai: chạy trước mọi kiểm tra truy cập.
const publicRouter = new Router();
registerWebhooksRoutes(publicRouter, svc);
registerWebWidgetRoutes(publicRouter, svc);

// Còn lại: trang quản trị và /api/*. Route đăng ký trước thắng, nên đường hẹp đặt trước đường rộng.
const appRouter = new Router();
registerStaticRoutes(appRouter, svc);
registerAuthRoutes(appRouter, svc);
registerStatusRoutes(appRouter, svc);
registerErpRoutes(appRouter, svc);
registerPostChannelRoutes(appRouter, svc);
registerSettingsRoutes(appRouter, svc);
registerDomainRoutes(appRouter, svc);
registerChannelsRoutes(appRouter, svc);
registerDocumentsRoutes(appRouter, svc);
registerInboxRoutes(appRouter, svc);
registerStaffRoutes(appRouter, svc);

const staffLookup = (id) => (config.get().staff || []).find((x) => x.id === id);

const server = http.createServer(async (req, res) => {
  const ctx = new RequestContext(req, res);
  const p = ctx.path;
  const origin = req.headers.origin;
  if (origin && DASHBOARD_ORIGINS.has(origin) && p.startsWith("/api/")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Phien");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  }
  try {
    if (await publicRouter.dispatch(ctx)) return;
    const zaloFile = zaloVerifyFile(p);
    if (zaloFile) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(zaloFile); }

    if (ctx.viaTunnel && !ADMIN_OVER_HTTPS) {
      // Trang chủ qua đường hầm chỉ chứa thẻ meta xác thực của Zalo, không lộ trang quản trị.
      const meta = p === "/" ? zaloVerifyMeta() : "";
      if (meta) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(`<!doctype html><html><head>${meta}</head><body></body></html>`); }
      res.writeHead(404); return res.end();
    }

    ctx.session = sessions.resolve(req, staffLookup);
    if (await appRouter.dispatch(ctx)) return;
    if (!p.startsWith("/api/")) { res.writeHead(404); return res.end(); }
    if (!ctx.session) return ctx.json(401, { loi: "Chưa đăng nhập." });
    if (ctx.session.vai === "nv" && !staffMayAccess(p)) return ctx.json(403, { loi: "Tài khoản nhân viên chỉ dùng Hộp thư." });
    ctx.json(404, { loi: "Không có đường dẫn này." });
  } catch (e) {
    ctx.json(500, { loi: String(e?.message || e) });
  }
});

export { server };
if (!process.env.REVID_GOP) server.listen(PORT, HOST, () => {
  console.log(`ChannelCue · Kênh Chat chạy ở cổng ${PORT}`);
  if (!process.env.MAT_KHAU) console.log(`Mật khẩu trang quản trị nằm trong ${CONFIG_FILE} (trường password).`);
});
