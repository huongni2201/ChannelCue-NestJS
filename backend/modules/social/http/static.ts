import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, FRONTEND_BUILD, FRONTEND_ASSETS } from "../../../infrastructure/store.js";
import * as lab from "../ai/lab.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";
import { send } from "./router.js";
import { dashboardKeyAtPath } from "../../../../shared/nav.js";

// Giao diện dashboard: một tệp React đã build (frontend/ → frontend/build/index.html), có sẵn trong repo.
const DASHBOARD_FILE = path.join(FRONTEND_BUILD, "index.html");
const HTML = "text/html; charset=utf-8";

export function serveStatic(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, pathname: string) {
  // icon nhỏ để trình duyệt không báo 404 mỗi lần mở dashboard
  if (pathname === "/favicon.ico") {
    res.writeHead(204, { "cache-control": "max-age=86400" });
    res.end();
    return;
  }
  // Bản extension đóng gói sẵn để tải ngay từ dashboard.
  if (pathname === "/channelcue-extension.zip" || pathname === "/revidapi-social-extension.zip" || pathname === "/extension.zip") {
    const zip = path.join(FRONTEND_ASSETS, "channelcue-extension.zip");
    if (!fs.existsSync(zip)) return send(res, 404, "Chưa có gói extension. Xem mục Tải extension Chrome trong README.");
    res.writeHead(200, {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="channelcue-extension.zip"',
      "cache-control": "no-cache",
    });
    fs.createReadStream(zip).pipe(res);
    return;
  }
  // Các đường dẫn dashboard dùng chung React shell.
  if ((req.method === "GET" || req.method === "HEAD") && (pathname === "/index.html" || dashboardKeyAtPath(pathname))) {
    if (!fs.existsSync(DASHBOARD_FILE)) return send(res, 404, "Chưa có giao diện dashboard. Chạy `npm run build:dashboard`.");
    res.writeHead(200, { "content-type": HTML, "cache-control": "no-cache" });
    fs.createReadStream(DASHBOARD_FILE).pipe(res);
    return;
  }
  return send(res, 404, "not found");
}

function sendFile(res: import("node:http").ServerResponse, file: string, contentType: string) {
  res.writeHead(200, { "content-type": contentType });
  return fs.createReadStream(file).pipe(res);
}

// File sinh ra lúc chạy: ảnh chụp màn hình, file lab, media. Trả true nếu pathname thuộc nhóm này.
export function serveGeneratedFile(res: import("node:http").ServerResponse, pathname: string) {
  const shot = pathname.match(/^\/shots\/([\w.-]+\.png)$/);
  if (shot) {
    const full = path.join(DATA_DIR, "shots", shot[1]);
    if (!fs.existsSync(full)) send(res, 404, "not found"); else sendFile(res, full, "image/png");
    return true;
  }
  const labFile = pathname.match(/^\/lab\/(lv_[\w-]+)\/(.+)$/);
  if (labFile) {
    const f = lab.labFile(labFile[1], labFile[2]);
    if (!f) send(res, 404, "not found"); else sendFile(res, f.full, f.type);
    return true;
  }
  const media = pathname.match(/^\/media\/([\w.-]+\.(png|jpg|jpeg|webp|mp4))$/);
  if (media) {
    const full = path.join(MEDIA_DIR, media[1]);
    if (!fs.existsSync(full)) send(res, 404, "not found");
    else sendFile(res, full, media[2] === "mp4" ? "video/mp4" : `image/${media[2] === "jpg" ? "jpeg" : media[2]}`);
    return true;
  }
  return false;
}

