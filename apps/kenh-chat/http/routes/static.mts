import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStaticRoutes(router: Router, svc: AppServices) {
  const { APP_DIR, LICENSE_STATE, checkLicense, zaloVerifyMeta, readUiFile, DIST_DIR } = svc;
  router.add("POST", "/bang-trang", "public", async (ctx) => {
    const { req, res } = ctx;
    const nguon = String(req.headers.origin || "");
    if (nguon && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(nguon)) { res.writeHead(403); return res.end(); }
    const { ten, html } = JSON.parse((await ctx.readBody(5e6)).toString() || "{}");
    if (!html || typeof html !== "string") return ctx.json(400, { loi: "trống" });
    const thuMuc = path.join(os.homedir(), ".revidapi", "trang-web");
    fs.mkdirSync(thuMuc, { recursive: true });
    const goc3 = String(ten || "trang").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trang";
    const tenTep = goc3 + "-" + Date.now().toString(36) + ".html";
    fs.writeFileSync(path.join(thuMuc, tenTep), html);
    return ctx.json(200, { url: "/trang/" + tenTep, tep: path.join(thuMuc, tenTep) });
  });
  router.add("GET", "/trang/*", "public", async (ctx) => {
    const { res } = ctx;
    const p = ctx.path;
    const tenTep = path.basename(decodeURIComponent(p.slice(7)));
    const tep = path.join(os.homedir(), ".revidapi", "trang-web", tenTep);
    if (!/\.html$/.test(tenTep) || !fs.existsSync(tep)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return fs.createReadStream(tep).pipe(res);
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
    const tep = path.resolve(goc2, "." + decodeURIComponent(p.slice(5) || "/index.html").replace(/\/$/, "/index.html"));
    if (!tep.startsWith(goc2 + path.sep) || !fs.existsSync(tep) || !fs.statSync(tep).isFile()) { res.writeHead(404); return res.end(); }
    const LOAI = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".mp3": "audio/mpeg" };
    res.writeHead(200, { "Content-Type": LOAI[path.extname(tep).toLowerCase()] || "application/octet-stream", "Cache-Control": tep.includes(path.sep + "assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-cache" });
    // Mở trên chính máy này: gắn sẵn API key của Kênh Chat để khách không phải dán lại. Qua đường hầm thì không.
    if (tep.endsWith("index.html") && !quaHam && process.env.REVIDAPI_KEY) {
      const k = JSON.stringify(process.env.REVIDAPI_KEY).replace(/</g, "\\u003c");
      return res.end(fs.readFileSync(tep, "utf8").replace("<head>", `<head><script>try{localStorage.getItem("revidapi-key")||localStorage.setItem("revidapi-key",${k})}catch(e){}</script>`));
    }
    return fs.createReadStream(tep).pipe(res);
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
    const trang = await readUiFile(path.join(APP_DIR, "quan-tri.html"), res);
    if (trang === null) return;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    const meta = zaloVerifyMeta();
    return res.end(meta ? trang.replace(/<head>/i, "<head>" + meta) : trang);
  });
}
