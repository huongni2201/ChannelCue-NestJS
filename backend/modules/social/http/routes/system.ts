import { route, readJson } from "../router.js";
import { getDb, saveDb, log, tailLogs } from "../../../../infrastructure/store.js";
import { setLogLevel } from "../../../../infrastructure/logger.js";
import { applyAiPatch } from "../../ai/webchat/settings.js";

// Routes /api: system. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("PATCH", /^\/api\/settings$/, async (req) => {
  const body = await readJson(req);
  const d = getDb();
  for (const key of ["runDelayMs", "requestTimeoutMs", "maxLogs"]) {
    if (body[key] !== undefined) d.settings[key] = Math.max(0, Number(body[key]));
  }
  if (body.maxLogs) d.settings.maxLogs = Math.max(50, Number(body.maxLogs));
  if (body.logLevel !== undefined) d.settings.logLevel = setLogLevel(body.logLevel);
  if (body.accountHourlyCap !== undefined) d.settings.accountHourlyCap = Math.min(30, Math.max(1, Number(body.accountHourlyCap) || 6));
  if (body.accountDailyCap !== undefined) d.settings.accountDailyCap = Math.min(100, Math.max(1, Number(body.accountDailyCap) || 25));
  if (body.maxConcurrentBrowsers !== undefined) d.settings.maxConcurrentBrowsers = Math.min(10, Math.max(1, Math.floor(Number(body.maxConcurrentBrowsers) || 4)));
  applyAiPatch(d.settings, body);
  saveDb();
  log("info", "Đã cập nhật cài đặt", { logLevel: d.settings.logLevel }, "system");
  return { ...d.settings };
});

route("GET", /^\/api\/logs$/, async (req) => {
  const url = new URL(req.url, "http://x");
  return tailLogs(Math.min(500, Number(url.searchParams.get("limit") || 100)));
});
