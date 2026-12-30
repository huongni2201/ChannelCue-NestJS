import { createHash } from "node:crypto";
import { getDb, saveFailing, tailLogs } from "../../infrastructure/store.js";
import { nowIso } from "../../infrastructure/util.js";
import { listPlatforms } from "./platforms/ops.js";
import { agyPath } from "./ai/agy.js";
import { codexPath } from "./ai/codex.js";
import * as tasks from "./queue/tasks.js";
import * as boot from "./queue/boot.js";
import { listAccounts } from "./accounts/accounts.js";
import { bridgeStats } from "./queue/runner.js";
import { listJobs, isJobRunning } from "./queue/jobs.js";
import { compactPosts, listPosts } from "./social/posts.js";
import { cors, send, dispatch, isAllowedOrigin } from "./http/router.js";
import { serveStatic, serveGeneratedFile } from "./http/static.js";
import { PHONE_PATH, servePhonePage } from "./http/phone-page.js";
import { createLogger } from "../../infrastructure/logger.js";
import { isForwarded } from "../../infrastructure/net-guard.js";
import "./http/routes/index.js";   // nạp các module route; import này phải có để router có dữ liệu

const appLog = createLogger("app");

export { cors };


/** Trạng thái module cho health và trang Cảnh báo; thêm `storage` khi đang không ghi được dữ liệu. */
export const appStatus = (apps: Record<string, { ok: boolean }>): Record<string, { ok: boolean }> =>
  (saveFailing() ? { ...apps, storage: { ok: false } } : apps);

export async function dashboardHealth(modules: Record<string, { ok: boolean }>) {
  const apps = appStatus(modules);
  const ok = Object.values(apps).every((app) => app.ok);
  return { ok, name: "ChannelCue", at: nowIso(), pid: process.pid, tasks: await boot.status(), queue: await tasks.queueCounts(), apps };
}

export async function dashboardState(compact = false) {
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
    bridge: bridgeStats(),
    agyReady: !!agyPath(),
    codexReady: !!codexPath(),
    logs: tailLogs(60),
    posts: compact ? compactPosts(listPosts()) : listPosts(),
  };
}

/** Lượt hỏi định kỳ: dashboard gửi phiên bản đang giữ, không có gì mới thì khỏi gửi lại toàn bộ bài. */
export async function dashboardPoll(version: string) {
  const { at, ...state } = await dashboardState(true);
  // Kèm phút hiện tại: chữ kiểu "5 phút trước" tính lúc vẽ nên mỗi phút vẫn cần một lượt mới.
  const next = createHash("sha1").update(at.slice(0, 16)).update(JSON.stringify(state)).digest("base64url");
  return next === version ? { unchanged: true, version } : { ...state, at, version: next };
}

export function denyForwardedRequest(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) {
  const viaTunnel = isForwarded(req.headers);
  // Kiểm trên đường đã chuẩn hoá: handleRequest dùng new URL(), nên "/chat-hub/%2e%2e/api/x" thành "/api/x".
  const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  const deny = (msg: string) => { res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end(msg); return true; };
  if (viaTunnel) {
    // Express định tuyến theo đường dẫn thô: đường thô khác bản đã kiểm thì không cho qua.
    if ((req.url || "/").split("?")[0] !== pathname) return deny("Đường dẫn không hợp lệ.");
    return /^\/(chat-hub\/|webhook\/|board\/|board$|web-widget\.js|zalo_verifier)/.test(pathname) || PHONE_PATH.test(pathname) ? false : deny("Chỉ mở trên máy này.");
  }
  // Chống DNS rebinding: trên máy này Host phải là địa chỉ local.
  const host = String(req.headers.host || "").replace(/:\d+$/, "");
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(host)) return deny("Host không hợp lệ.");
  // Chống CSRF: trang web lạ không được gửi lệnh ghi vào API local.
  const origin = req.headers.origin;
  if (origin && !/^(GET|HEAD|OPTIONS)$/.test(req.method || "") && !isAllowedOrigin(origin || "")) return deny("Origin không được phép.");
  return false;
}

export function handleRequest(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (servePhonePage(req, res, pathname)) return;
  if (serveGeneratedFile(res, pathname)) return;
  if (dispatch(req, res, pathname, url)) return;

  if (pathname.startsWith("/api/")) {
    appLog.warn(`404 ${req.method} ${pathname}`);
    return send(res, 404, { error: `no route: ${req.method} ${pathname}` });
  }
  return serveStatic(req, res, pathname);
}
