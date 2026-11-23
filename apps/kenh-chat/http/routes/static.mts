import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStaticRoutes(router: Router, svc: AppServices) {
  const { APP_DIR, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = svc;
  router.add("POST", "/bang-trang", "public", async (ctx) => {
    const { req, res } = ctx;
    const source = String(req.headers.origin || "");
    if (source && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(source)) { res.writeHead(403); return res.end(); }
    const { ten: name, html } = JSON.parse((await ctx.readBody(5e6)).toString() || "{}");
    if (!html || typeof html !== "string") return ctx.json(400, { loi: "trống" });
    const folder = path.join(os.homedir(), ".revidapi", "trang-web");
    fs.mkdirSync(folder, { recursive: true });
    const goc3 = String(name || "trang").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trang";
    const fileName = goc3 + "-" + Date.now().toString(36) + ".html";
    fs.writeFileSync(path.join(folder, fileName), html);
    return ctx.json(200, { url: "/trang/" + fileName, tep: path.join(folder, fileName) });
  });
  router.add("GET", "/trang/*", "public", async (ctx) => {
    const { res } = ctx;
    const p = ctx.path;
    const fileName = path.basename(decodeURIComponent(p.slice(7)));
    const file = path.join(os.homedir(), ".revidapi", "trang-web", fileName);
    if (!/\.html$/.test(fileName) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return fs.createReadStream(file).pipe(res);
  });
  router.add("*", /^\/bang(\/|$)/, "public", async (ctx) => {
    const { res } = ctx;
    const p = ctx.path;
    const quaHam = ctx.viaTunnel;
if (!process.env.KENH_BANG_DIR) { res.writeHead(404); return res.end(); }
    if (p === "/bang") { res.writeHead(302, { Location: "/bang/" }); return res.end(); }
    if (LICENSE_STATE.hong >= 2) {
      // Khách vừa đổi key ở /quan-tri thì lần mở sau kiểm lại ngay (tối đa 1 lần/phút).
      if (Date.now() - LICENSE_STATE.luc > 60e3) checkLicense();
      res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
      return res.end('<!doctype html><meta charset="utf-8"><title>Cần API key</title><body style="font:16px system-ui;max-width:560px;margin:60px auto;padding:0 16px"><h2>API key không còn dùng được</h2><p>Phần mềm cần API key RevidAPI còn hiệu lực. Lấy key ở <b>revidapi.com/dashboard</b>, rồi dán vào trang <a href="/quan-tri">Quản trị Kênh Chat</a> và tải lại trang này.</p></body>');
    }
    const goc2 = path.resolve(process.env.KENH_BANG_DIR);
    const file = path.resolve(goc2, "." + decodeURIComponent(p.slice(5) || "/index.html").replace(/\/$/, "/index.html"));
    if (!file.startsWith(goc2 + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    const LOAI = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".mp3": "audio/mpeg" };
    res.writeHead(200, { "Content-Type": LOAI[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": file.includes(path.sep + "assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-cache" });
    // Mở trên chính máy này: gắn sẵn API key của Kênh Chat để khách không phải dán lại. Qua đường hầm thì không.
    if (file.endsWith("index.html") && !quaHam && process.env.REVIDAPI_KEY) {
      const k = JSON.stringify(process.env.REVIDAPI_KEY).replace(/</g, "\\u003c");
      return res.end(fs.readFileSync(file, "utf8").replace("<head>", `<head><script>try{localStorage.getItem("revidapi-key")||localStorage.setItem("revidapi-key",${k})}catch(e){}</script>`));
    }
    return fs.createReadStream(file).pipe(res);
  });
  router.add("GET", "/quan-tri.js", "public", async (ctx) => {
    const { res } = ctx;
    const script = await readUiFile(path.join(DIST_DIR, "client", "quan-tri.js"), res);
    if (script === null) return;
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(script);
  });
  router.add("*", /^\/(index\.html|quan-tri)?$/, "public", async (ctx) => {
    const { res } = ctx;
    const p = ctx.path;
if (p === "/" && process.env.KENH_BANG_DIR) { res.writeHead(302, { Location: "/bang/" }); return res.end(); }
    const page = await readUiFile(path.join(APP_DIR, "quan-tri.html"), res);
    if (page === null) return;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    const meta = zaloVerifyMeta();
    return res.end(meta ? page.replace(/<head>/i, "<head>" + meta) : page);
  });
}
