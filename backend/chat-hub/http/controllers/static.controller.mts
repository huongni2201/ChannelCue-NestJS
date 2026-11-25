import { All, Controller, Get, Inject, Post } from "@nestjs/common";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppServices } from "../../bootstrap.mjs";
import { Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@Controller()
export class StaticController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("save-page")
  @Access("public")
  @RawHandler()
  async postSavePage(ctx: RequestContext) {
    const { APP_DIR, FRONTEND_BUILD, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = this.svc;

    const { req, res } = ctx;
    const source = String(req.headers.origin || "");
    if (source && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(source)) { res.writeHead(403); return res.end(); }
    const { ten: name, html } = JSON.parse((await ctx.readBody(5e6)).toString() || "{}");
    if (!html || typeof html !== "string") return ctx.json(400, { loi: "trống" });
    const folder = path.join(os.homedir(), ".revidapi", "trang-web");
    fs.mkdirSync(folder, { recursive: true });
    const slug = String(name || "trang").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trang";
    const fileName = slug + "-" + Date.now().toString(36) + ".html";
    fs.writeFileSync(path.join(folder, fileName), html);
    return ctx.json(200, { url: "/pages/" + fileName, tep: path.join(folder, fileName) });
  }

  @Get("pages/{*path}")
  @Access("public")
  @RawHandler()
  async getPagesWildcard(ctx: RequestContext) {
    const { APP_DIR, FRONTEND_BUILD, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = this.svc;

    const { res } = ctx;
    const p = ctx.path;
    const fileName = path.basename(decodeURIComponent(p.slice(7)));
    const file = path.join(os.homedir(), ".revidapi", "trang-web", fileName);
    if (!/\.html$/.test(fileName) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return fs.createReadStream(file).pipe(res);
  }

  @All(["board","board/{*path}"])
  @Access("public")
  @RawHandler()
  async anyBoard(ctx: RequestContext) {
    const { APP_DIR, FRONTEND_BUILD, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = this.svc;

    const { res } = ctx;
    const p = ctx.path;
    if (!process.env.KENH_BANG_DIR) { res.writeHead(404); return res.end(); }
    if (p === "/board") { res.writeHead(302, { Location: "/board/" }); return res.end(); }
    if (LICENSE_STATE.hong >= 2) {
      // Khách vừa đổi key ở /admin thì lần mở sau kiểm lại ngay (tối đa 1 lần/phút).
      if (Date.now() - LICENSE_STATE.luc > 60e3) checkLicense();
      res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
      return res.end('<!doctype html><meta charset="utf-8"><title>Cần API key</title><body style="font:16px system-ui;max-width:560px;margin:60px auto;padding:0 16px"><h2>API key không còn dùng được</h2><p>Phần mềm cần API key RevidAPI còn hiệu lực. Lấy key ở <b>revidapi.com/dashboard</b>, rồi dán vào trang <a href="/admin">Quản trị Kênh Chat</a> và tải lại trang này.</p></body>');
    }
    const rootDir = path.resolve(process.env.KENH_BANG_DIR);
    const file = path.resolve(rootDir, "." + decodeURIComponent(p.slice(6) || "/index.html").replace(/\/$/, "/index.html"));
    if (!file.startsWith(rootDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    const MIME_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".mp3": "audio/mpeg" };
    res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": file.includes(path.sep + "assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-cache" });
    // Không chèn API key vào HTML: khóa chỉ ở server, khách tự nhập trong bảng nếu cần.
    return fs.createReadStream(file).pipe(res);
  }

  @All(["/","index.html","admin"])
  @Access("public")
  @RawHandler()
  async anyRoot(ctx: RequestContext) {
    const { APP_DIR, FRONTEND_BUILD, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = this.svc;

    const { res } = ctx;
    const p = ctx.path;
    if (p === "/" && process.env.KENH_BANG_DIR) { res.writeHead(302, { Location: "/board/" }); return res.end(); }
    const page = await readUiFile(path.join(FRONTEND_BUILD, "admin.html"), res);
    if (page === null) return;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    const meta = zaloVerifyMeta();
    return res.end(meta ? page.replace(/<head>/i, "<head>" + meta) : page);
  }
}
