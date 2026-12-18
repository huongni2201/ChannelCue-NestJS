import { All, Inject } from "@nestjs/common";
import fs from "node:fs";
import path from "node:path";
import type { AppServices } from "../../bootstrap.mjs";
import { Access, ChatHubController, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

/** Bảng bán hàng: có cả ở /board (đường công khai qua tunnel) lẫn /chat-hub/board. */
@ChatHubController("")
export class BoardController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @All(["board","board/{*path}"])
  @Access("public")
  @RawHandler()
  async anyBoard(ctx: RequestContext) {
    const { APP_DIR, FRONTEND_BUILD, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = this.svc;

    const { res } = ctx;
    const p = ctx.path;
    if (!process.env.KENH_BANG_DIR) { res.writeHead(404); return res.end(); }
    if (p === "/board") { res.writeHead(302, { Location: ctx.prefix + "/board/" }); return res.end(); }
    if (LICENSE_STATE.hong >= 2) {
      // Khách vừa đổi key ở trang quản trị thì lần mở sau kiểm lại ngay (tối đa 1 lần/phút).
      if (Date.now() - LICENSE_STATE.luc > 60e3) checkLicense();
      res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
      return res.end('<!doctype html><meta charset="utf-8"><title>Cần API key</title><body style="font:16px system-ui;max-width:560px;margin:60px auto;padding:0 16px"><h2>API key không còn dùng được</h2><p>Phần mềm cần API key RevidAPI còn hiệu lực. Lấy key ở <b>revidapi.com/dashboard</b>, rồi dán vào trang <a href="/">Quản trị ChannelCue</a> và tải lại trang này.</p></body>');
    }
    const rootDir = path.resolve(process.env.KENH_BANG_DIR);
    const file = path.resolve(rootDir, "." + decodeURIComponent(p.slice(6) || "/index.html").replace(/\/$/, "/index.html"));
    if (!file.startsWith(rootDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    const MIME_TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".mp3": "audio/mpeg" };
    res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": file.includes(path.sep + "assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-cache" });
    // Không chèn API key vào HTML: khóa chỉ ở server, khách tự nhập trong bảng nếu cần.
    return fs.createReadStream(file).pipe(res);
  }
}
