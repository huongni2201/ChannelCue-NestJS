import { route, readJson } from "../router.js";
import * as mk from "../../social/marketing.js";
import * as comp from "../../social/competitors.js";

// Routes /api: marketing. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
// Cùng một hàng đợi browser với publisher → mỗi lúc chỉ một thao tác trình duyệt.
// /api/leads (unified) vẫn là danh sách khách chính; /api/mk/leads chỉ lọc theo radar.
route("GET", /^\/api\/mk\/rotations$/, async () => mk.listRotations());

route("POST", /^\/api\/mk\/rotations$/, async (req) => mk.saveRotation(await readJson(req)));
route("DELETE", /^\/api\/mk\/rotations\/([\w-]+)$/, async (_req, [x]) => mk.deleteRotation(x));
route("POST", /^\/api\/mk\/rotations\/([\w-]+)\/(start|pause|reset|retry|rewrite)$/, async (_req, [x, a]) => mk.controlRotation(x, a));
route("POST", /^\/api\/mk\/approvals$/, async (req) => { const b = await readJson(req); return mk.checkApprovals(b.accountId, b.groupIds); });
route("GET", /^\/api\/mk\/approvals\/([\w-]+)$/, async (_req, [x]) => mk.listApprovals(x));
route("GET", /^\/api\/mk\/radars$/, async () => mk.listRadars());
route("POST", /^\/api\/mk\/radars$/, async (req) => mk.saveRadar(await readJson(req)));
route("DELETE", /^\/api\/mk\/radars\/([\w-]+)$/, async (_req, [x]) => mk.deleteRadar(x));
route("POST", /^\/api\/mk\/radars\/([\w-]+)\/run$/, async (_req, [x]) => mk.runRadarNow(x));
route("GET", /^\/api\/mk\/leads$/, async (_req, _m, url) => mk.listLeads({ status: url?.searchParams?.get("status") || "" }));
route("PATCH", /^\/api\/mk\/leads\/([\w-]+)$/, async (req, [x]) => mk.updateLead(x, await readJson(req)));
route("POST", /^\/api\/mk\/leads\/([\w-]+)\/rewrite$/, async (_req, [x]) => mk.rewriteLead(x));
route("POST", /^\/api\/mk\/leads\/([\w-]+)\/send$/, async (req, [x]) => mk.sendLeadReply(x, await readJson(req)));
route("GET", /^\/api\/mk\/bumps$/, async () => mk.listBumps());
route("POST", /^\/api\/mk\/bumps$/, async (req) => mk.saveBump(await readJson(req)));
route("DELETE", /^\/api\/mk\/bumps\/([\w-]+)$/, async (_req, [x]) => mk.deleteBump(x));
route("POST", /^\/api\/mk\/bumps\/([\w-]+)\/run$/, async (_req, [x]) => mk.runBumpNow(x));
route("GET", /^\/api\/mk\/groupscans$/, async () => mk.listGroupScans());
route("POST", /^\/api\/mk\/groupsearch$/, async (req) => { const b = await readJson(req); return mk.startGroupSearch(b.accountId, b.q); });
route("POST", /^\/api\/mk\/keywordscan$/, async (req) => { const b = await readJson(req); return mk.startKeywordScan(b.accountId, b.groups, b.keywords); });
route("POST", /^\/api\/mk\/groups\/join$/, async (req) => { const b = await readJson(req); return mk.joinGroups(b.accountId, b.groups, { dryRun: !!b.dryRun }); });

route("GET", /^\/api\/mk\/badges$/, async () => mk.marketingBadges());

route("GET", /^\/api\/competitors$/, async () => comp.listCompetitors());
route("POST", /^\/api\/competitors$/, async (req) => comp.addCompetitor(await readJson(req)));
route("DELETE", /^\/api\/competitors\/([\w-]+)$/, async (_req, [x]) => comp.deleteCompetitor(x));
route("POST", /^\/api\/competitors\/([\w-]+)\/scan$/, async (_req, [x]) => comp.scanCompetitor(x));
route("POST", /^\/api\/competitors\/remake$/, async (req) => comp.remakeCompetitorPost(await readJson(req)));
