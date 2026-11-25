import { getDb, tailLogs } from "./core/store.js";
import { nowIso } from "./core/util.js";
import { listPlatforms } from "./platforms/ops.js";
import * as tasks from "./queue/tasks.js";
import * as boot from "./queue/boot.js";
import { listAccounts } from "./accounts/accounts.js";
import { runStats, bridgeStats } from "./queue/runner.js";
import { listJobs, isJobRunning } from "./queue/jobs.js";
import { listPosts } from "./social/posts.js";
import * as embeddedApps from "./embedded-apps.js";
import { cors, send, dispatch, isAllowedOrigin } from "./http/router.js";
import { serveStatic, serveGeneratedFile } from "./http/static.js";
import { createLogger, errorMeta } from "./core/logger.js";
import "./http/routes/index.js";   // nạp các module route; import này phải có để router có dữ liệu

const appLog = createLogger("app");

export { cors };


export async function dashboardHealth() {
  const apps = await embeddedApps.status();
  const ok = Object.values(apps).every((app) => app.ok);
  return { ok, name: "ChannelCue", at: nowIso(), pid: process.pid, tasks: await boot.status(), queue: await tasks.queueCounts(), apps };
}

export async function dashboardState() {
  const d = getDb();
  const platforms = listPlatforms({ customOps: d.customOps });
  const accounts = listAccounts();
  const { revidapiKey: _droppedKey, ...publicSettings } = d.settings || {};
  return {
    at: nowIso(),
    settings: publicSettings,
    platforms,
    accounts,
    jobs: listJobs().map((j) => ({ ...j, running: isJobRunning(j.id) })),
    stats: await runStats(),
    bridge: bridgeStats(),
    logs: tailLogs(60),
    posts: listPosts(),
  };
}

export function denyForwardedRequest(req, res) {
  const viaTunnel = !!(req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || req.headers["x-forwarded-for"]);
  // Kiểm trên đường đã chuẩn hoá: handleRequest dùng new URL(), nên "/chat-hub/%2e%2e/api/x" thành "/api/x".
  const pathname = new URL(req.url, "http://127.0.0.1").pathname;
  const deny = (msg) => { res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end(msg); return true; };
  if (viaTunnel) {
    return /^\/(chat-hub\/|webhook\/|board\/|board$|web-widget\.js|zalo_verifier)/.test(pathname) ? false : deny("Chỉ mở trên máy này.");
  }
  // Chống DNS rebinding: trên máy này Host phải là địa chỉ local.
  const host = String(req.headers.host || "").replace(/:\d+$/, "");
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(host)) return deny("Host không hợp lệ.");
  // Chống CSRF: trang web lạ không được gửi lệnh ghi vào API local.
  const origin = req.headers.origin;
  if (origin && !/^(GET|HEAD|OPTIONS)$/.test(req.method) && !isAllowedOrigin(origin)) return deny("Origin không được phép.");
  return false;
}

export function handleRequest(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const pathname = url.pathname;
  // Đường hầm Cloudflare của Kênh Chat trỏ vào cổng này: từ Internet chỉ cho webhook/bảng công khai của Kênh Chat.
  if (/^\/(chat-hub(?:\/|$)|video-studio\/|webhook\/|board\/|board$|web-widget\.js|zalo_verifier)/.test(pathname)) {
    embeddedApps.forward(req, res).catch((e) => {
      appLog.error(`Chuyển tiếp ${req.method} ${pathname} lỗi`, errorMeta(e));
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e.message));
    });
    return;
  }
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (serveGeneratedFile(res, pathname)) return;
  if (dispatch(req, res, pathname, url)) return;

  if (pathname.startsWith("/api/")) {
    appLog.warn(`404 ${req.method} ${pathname}`);
    return send(res, 404, { error: `no route: ${req.method} ${pathname}` });
  }
  return serveStatic(req, res, pathname);
}
