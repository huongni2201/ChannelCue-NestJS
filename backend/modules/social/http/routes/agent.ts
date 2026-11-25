import { route, readJson } from "../router.js";
import * as tasks from "../../queue/tasks.js";
import { id } from "../../../../infrastructure/util.js";
import * as agent from "../../ai/agent.js";

// Routes /api: agent. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/agent$/, async () => agent.agentStatus());
route("PATCH", /^\/api\/agent$/, async (req) => agent.updateAgentSettings(await readJson(req)));

// Gọi MỘT tool đơn lẻ ngoài một lượt chạy AI — để vận hành tay và để test.
// Không đụng hạn mức của lượt chạy; tool tự kiểm hạn mức của nó.
route("GET", /^\/api\/agent\/tools$/, async () => ({ tools: agent.__toolNames(), count: agent.__toolNames().length }));

route("POST", /^\/api\/agent\/tools\/([a-z_]+)$/, async (req, [name]) => {
  const body = await readJson(req).catch(() => ({}));
  const args = body?.args ?? body ?? {};
  const at = Date.now();
  const result = await agent.__runTool(name, args, { id: "manual", credits: 0 });
  return { tool: name, ok: true, ms: Date.now() - at, result };
});

route("GET", /^\/api\/agent\/runs$/, async () => agent.listRuns());
route("POST", /^\/api\/agent\/runs$/, async (req) => agent.startRun((await readJson(req)).goal));
route("POST", /^\/api\/agent\/runs\/([\w-]+)\/stop$/, async (_r, [rid]) => agent.stopRun(rid));
route("DELETE", /^\/api\/agent\/runs\/([\w-]+)$/, async (_r, [rid]) => agent.deleteRun(rid));
route("GET", /^\/api\/agent\/tasks$/, async () => agent.listTasks());
route("POST", /^\/api\/agent\/tasks$/, async (req) => agent.saveTask(await readJson(req)));
route("DELETE", /^\/api\/agent\/tasks\/([\w-]+)$/, async (_r, [tid]) => agent.deleteTask(tid));
