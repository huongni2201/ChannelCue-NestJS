import { route, readJson } from "../router.js";
import { getDb, saveDb } from "../../../../infrastructure/store.js";
import * as bridge from "../../platforms/bridge.js";
import { assertAutomation, capUsage, DAILY_CAPS } from "../../accounts/guard.js";
import { browserExecutable } from "../../accounts/profiles.js";
import * as tasks from "../../social/browser-tasks.js";
import * as recorder from "../../social/recorder.js";
import * as outreach from "../../social/outreach.js";

// Routes /api: việc chạy trong trình duyệt của app (quét, úp bài, quét tự động, ghi request, op tự tạo).
route("GET", /^\/api\/browser\/status$/, async () => {
  const db = getDb();
  return {
    ok: true,
    ready: !!browserExecutable(),
    paused: db.settings.automationPaused === true,
    leads: (db.leads || []).length,
    scans: (db.leadScans || []).length,
    customOps: (db.customOps || []).length,
    outreach: outreach.stats(),
    lastScan: (db.leadScans || [])[0] || null,
  };
});

route("POST", /^\/api\/browser\/run$/, async (req) => {
  const clean = tasks.cleanScanRequest(await readJson(req));
  assertAutomation(clean.accountId);
  const task = bridge.enqueueScanTask(clean);
  tasks.runBrowserTask(task);
  return { ok: true, taskId: task.id };
});

route("GET", /^\/api\/browser\/run$/, async () => ({
  ok: true,
  tasks: bridge.listScanTasks(20),
  limits: DAILY_CAPS,
  usage: Object.fromEntries((getDb().accounts || []).filter((a) => a.platform === "facebook").map((a) => [a.id, capUsage(a.id)])),
}));

route("GET", /^\/api\/browser\/run\/([\w-]+)$/, async (_req, [taskId]) => {
  const t = bridge.listScanTasks(30).find((x) => x.id === taskId);
  if (!t) throw new Error("không tìm thấy việc");
  return { ok: true, task: t };
});

route("GET", /^\/api\/auto-scan$/, async () => ({ ok: true, config: tasks.autoScanConfig() }));
route("PATCH", /^\/api\/auto-scan$/, async (req) => ({ ok: true, config: tasks.saveAutoScan(await readJson(req)) }));

route("GET", /^\/api\/browser\/recorder$/, async () => recorder.recordingState());
route("POST", /^\/api\/browser\/recorder$/, async (req) => recorder.startRecording(String((await readJson(req)).accountId || "")));
route("POST", /^\/api\/browser\/recorder\/save$/, async (req) => recorder.saveRecords((await readJson(req)).indexes));
route("DELETE", /^\/api\/browser\/recorder$/, async () => recorder.stopRecording());

route("POST", /^\/api\/custom-ops$/, async (req) => ({ status: 201, body: recorder.saveCustomOp(await readJson(req)) }));

route("DELETE", /^\/api\/custom-ops\/([\w-]+)\/([\w.-]+)$/, async (_req, [platform, opId]) => {
  const d = getDb();
  d.customOps ??= [];
  const before = d.customOps.length;
  d.customOps = d.customOps.filter((o) => !(o.platform === platform && o.id === opId));
  saveDb();
  return { deleted: before - d.customOps.length };
});
