import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { createLogger } from "../../../src/core/logger.js";
import { viaTunnel } from "../auth.mjs";
import { OPEN_PATH, SERVICES } from "./support.mjs";

const httpLog = createLogger("chat-hub:http");

/**
 * Everything that runs before routing: CORS for the dashboard, then (except open routes) the Zalo verification file and the tunnel check (Internet requests get nothing but the open routes).
 */
@Injectable()
export class GatewayMiddleware implements NestMiddleware {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  use(req, res, next) {
    const started = Date.now();
    const path = new URL(req.url || "/", "http://x").pathname;
    res.on("finish", () => {
      const durationMs = Date.now() - started;
      const status = res.statusCode || 200;
      if (status >= 500) httpLog.error(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else if (status >= 400) httpLog.warn(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else if (req.method !== "GET" || durationMs > 1000) httpLog.info(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else httpLog.debug(`${req.method} ${path} → ${status} (${durationMs}ms)`);
    });
    const { DASHBOARD_ORIGINS, zaloVerifyFile, zaloVerifyMeta } = this.svc;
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
    // Không còn đăng nhập hay phân vai: ai tới được đây (không qua đường hầm) đều là chủ máy.
    req.session = { vai: "chu" };
    next();
  }
}
