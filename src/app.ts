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
import { cors, send, dispatch } from "./http/router.js";
import { serveStatic, serveGeneratedFile } from "./http/static.js";
import "./http/routes/index.js";   // nạp các module route; import này phải có để router có dữ liệu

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
  return {
    at: nowIso(),
    settings: { ...d.settings, revidapiKey: d.settings.revidapiKey ? "đã nhập" : "" },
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
  if (viaTunnel && !/^\/(kenh-chat\/|webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(req.url)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Chỉ mở trên máy này."); return true;
  }
  return false;
}

export function handleRequest(req, res) {
  // Đường hầm Cloudflare của Kênh Chat trỏ vào cổng này: từ Internet chỉ cho webhook/bảng công khai của Kênh Chat.
  if (/^\/(kenh-chat|dung-video|webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(req.url)) {
    embeddedApps.forward(req, res).catch((e) => { if (!res.headersSent) res.writeHead(500); res.end(String(e.message)); });
    return;
  }
  const url = new URL(req.url, "http://127.0.0.1");
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const pathname = url.pathname;
  if (serveGeneratedFile(res, pathname)) return;
  if (dispatch(req, res, pathname, url)) return;

  if (pathname.startsWith("/api/")) return send(res, 404, { error: `no route: ${req.method} ${pathname}` });
  return serveStatic(req, res, pathname);
}
