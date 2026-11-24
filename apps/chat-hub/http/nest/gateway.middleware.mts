import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { viaTunnel } from "../auth.mjs";
import { OPEN_PATH, SERVICES } from "./support.mjs";

/**
 * Everything that runs before routing: CORS for the dashboard, then (except open routes) the Zalo verification file, the tunnel check and the session lookup.
 */
@Injectable()
export class GatewayMiddleware implements NestMiddleware {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  use(req, res, next) {
    const { config, sessions, DASHBOARD_ORIGINS, zaloVerifyFile, zaloVerifyMeta } = this.svc;
    const path = new URL(req.url || "/", "http://x").pathname;
    const origin = req.headers.origin;
    if (origin && DASHBOARD_ORIGINS.has(origin) && path.startsWith("/api/")) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Phien");
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    }
    if (OPEN_PATH.test(path)) return next();
    const zaloFile = zaloVerifyFile(path);
    if (zaloFile) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(zaloFile); }
    if (viaTunnel(req)) {
      // Trang chủ qua đường hầm chỉ chứa thẻ meta xác thực của Zalo, không lộ trang quản trị.
      const meta = path === "/" ? zaloVerifyMeta() : "";
      if (meta) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(`<!doctype html><html><head>${meta}</head><body></body></html>`); }
      res.writeHead(404); return res.end();
    }
    req.session = sessions.resolve(req, (id) => (config.get().staff || []).find((x) => x.id === id));
    next();
  }
}
