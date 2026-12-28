import { aiUsageReport, todayAiUsage, parseUsageBudget, parseUsageRates } from "../../../../infrastructure/ai-usage.js";
import { agentSettings, usage } from "../../ai/agent-state.js";
import { route, readJson } from "../router.js";
import { listActivities } from "../../../../infrastructure/activity.js";
import { getDb, saveDb, log, tailLogs } from "../../../../infrastructure/store.js";
import { setLogLevel } from "../../../../infrastructure/logger.js";
import { applyAiPatch } from "../../ai/webchat/settings.js";

// Routes /api: system. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("PATCH", /^\/api\/settings$/, async (req) => {
  const body = await readJson(req);
  const d = getDb();
  for (const key of ["runDelayMs", "requestTimeoutMs", "maxLogs"]) {
    if (body[key] !== undefined && Number.isFinite(Number(body[key]))) d.settings[key] = Math.max(0, Number(body[key]));
  }
  if (Number(body.maxLogs)) d.settings.maxLogs = Math.max(50, Number(body.maxLogs));
  if (body.logLevel !== undefined) d.settings.logLevel = setLogLevel(body.logLevel);
  if (body.accountHourlyCap !== undefined) d.settings.accountHourlyCap = Math.min(30, Math.max(1, Number(body.accountHourlyCap) || 6));
  if (body.accountDailyCap !== undefined) d.settings.accountDailyCap = Math.min(100, Math.max(1, Number(body.accountDailyCap) || 25));
  if (body.maxConcurrentBrowsers !== undefined) d.settings.maxConcurrentBrowsers = Math.min(10, Math.max(1, Math.floor(Number(body.maxConcurrentBrowsers) || 4)));
  if (typeof body.automationPaused === "boolean") d.settings.automationPaused = body.automationPaused;
  applyAiPatch(d.settings, body);
  saveDb();
  log("info", "Đã cập nhật cài đặt", { logLevel: d.settings.logLevel }, "system");
  return { ...d.settings };
});

route("GET", /^\/api\/activities$/, async () => listActivities());

route("GET", /^\/api\/logs$/, async (req) => {
  const url = new URL(req.url, "http://x");
  return tailLogs(Math.min(500, Number(url.searchParams.get("limit") || 100)));
});

route("GET", /^\/api\/ai-usage$/, async (req) => {
  const days = Math.min(90, Math.max(1, Math.floor(Number(new URL(req.url, "http://x").searchParams.get("days")) || 7)));
  return { ...await aiUsageReport(days), dailyBudget: parseUsageBudget(getDb().settings.aiUsageBudget) ?? { tokens: 0, api_calls: 0, browser_tasks: 0 }, today: await todayAiUsage(), rates: parseUsageRates(getDb().settings.aiUsageRates) ?? [], agent: { today: usage(), limits: agentSettings().limits } };
});

route("PATCH", /^\/api\/ai-usage\/budget$/, async req => {
  const budget = parseUsageBudget(await readJson(req));
  if (!budget) return { status: 400, body: { error: "Nhập các ngưỡng nguyên không âm." } };
  getDb().settings.aiUsageBudget = budget;
  saveDb();
  return { budget };
});

route("PATCH", /^\/api\/ai-usage\/rates$/, async req => {
  const rates = parseUsageRates(await readJson(req));
  if (!rates) return { status: 400, body: { error: "Đơn giá không hợp lệ hoặc trùng nhà cung cấp và model." } };
  getDb().settings.aiUsageRates = rates;
  saveDb();
  return { rates };
});
