import { All, Get, Inject, Post } from "@nestjs/common";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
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
}
