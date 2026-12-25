import { route, readJson } from "../router.js";
import { listJobs as listEngage, createJob as createEngage, stopJob as stopEngage, deleteJob as deleteEngage } from "../../social/engage.js";
import { listCampaigns, createCampaign, updateCampaign, deleteCampaign, runCampaignNow, DEFAULT_AI_PROMPT } from "../../social/campaigns.js";

// Routes /api: campaigns. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/campaign-prompt$/, async () => ({ prompt: DEFAULT_AI_PROMPT }));
route("GET", /^\/api\/campaigns$/, async () => listCampaigns());
route("POST", /^\/api\/campaigns$/, async (req) => createCampaign(await readJson(req)));
route("PATCH", /^\/api\/campaigns\/([\w-]+)$/, async (req, [cid]) => updateCampaign(cid, await readJson(req)));
route("DELETE", /^\/api\/campaigns\/([\w-]+)$/, async (_req, [cid]) => deleteCampaign(cid));
route("POST", /^\/api\/campaigns\/([\w-]+)\/run$/, async (_req, [cid]) => runCampaignNow(cid));
route("GET", /^\/api\/engage$/, async () => listEngage());
route("POST", /^\/api\/engage$/, async (req) => createEngage(await readJson(req)));
route("POST", /^\/api\/engage\/([\w-]+)\/stop$/, async (_req, [jid]) => stopEngage(jid));
route("DELETE", /^\/api\/engage\/([\w-]+)$/, async (_req, [jid]) => deleteEngage(jid));
route("GET", /^\/api\/customer-care$/, async () => (await import("../../social/customer-care.js")).careState());
route("POST", /^\/api\/customer-care$/, async (req) => (await import("../../social/customer-care.js")).setCareMode((await readJson(req)).mode));
route("GET", /^\/api\/approvals$/, async () => { const c = await import("../../social/customer-care.js"); return { ...c.careState(), items: c.listPending() }; });
route("POST", /^\/api\/approvals\/([^/]+)\/ok$/, async (req, [k]) => (await import("../../social/customer-care.js")).approvePending(decodeURIComponent(k), await readJson(req).catch(() => ({}))));
route("POST", /^\/api\/approvals\/([^/]+)\/reject$/, async (_req, [k]) => (await import("../../social/customer-care.js")).rejectPending(decodeURIComponent(k)));
