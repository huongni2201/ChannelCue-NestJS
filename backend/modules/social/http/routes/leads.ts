import { route, readJson } from "../router.js";
import { getDb } from "../../../../infrastructure/store.js";
import * as bridge from "../../platforms/bridge.js";
import { id } from "../../../../infrastructure/util.js";
import * as leads from "../../social/leads.js";
import * as outreach from "../../social/outreach.js";

// Routes /api: leads. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
// Săn khách (Lead Radar rút gọn): quét feed nhóm → lọc từ khoá → bắt SĐT → lead + CSV.
route("GET", /^\/api\/leads$/, async (req) => leads.listLeads({ status: new URL(req.url, "http://x").searchParams.get("status"), q: new URL(req.url, "http://x").searchParams.get("q") }));

route("GET", /^\/api\/leads\/export\.csv$/, async () => ({ status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="leads.csv"' }, body: leads.leadsCsv() }));
route("GET", /^\/api\/lead-scans$/, async () => leads.listScans());
route("POST", /^\/api\/lead-scans$/, async (req) => leads.scanGroup(await readJson(req)));
route("PATCH", /^\/api\/leads\/([\w-]+)$/, async (req, [lid]) => leads.updateLead(lid, await readJson(req)));

route("DELETE", /^\/api\/leads\/([\w-]+)$/, async (_req, [lid]) => leads.deleteLead(lid));

// Nhắn tin chăm khách (Lead Outreach): lead → soạn tin → duyệt → extension gửi.
route("GET", /^\/api\/outreach$/, async (req) => {
  const u = new URL(req.url, "http://x");
  return {
    ok: true,
    items: outreach.listItems({ status: u.searchParams.get("status"), q: u.searchParams.get("q"), limit: u.searchParams.get("limit") }),
    stats: outreach.stats(),
    settings: outreach.getSettings(),
  };
});

route("GET", /^\/api\/outreach\/stats$/, async () => outreach.stats());
route("GET", /^\/api\/outreach\/settings$/, async () => outreach.getSettings());
route("PATCH", /^\/api\/outreach\/settings$/, async (req) => outreach.saveSettings(await readJson(req)));

route("GET", /^\/api\/outreach\/export\.csv$/, async () => ({
  status: 200,
  headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="tin-nhan.csv"' },
  body: outreach.outreachCsv(),
}));

route("POST", /^\/api\/outreach\/draft$/, async (req) => outreach.draftBatch(await readJson(req)));

route("POST", /^\/api\/outreach\/preview$/, async (req) => {
  const body = await readJson(req);
  const lead = body.lead || getDb().leads?.find((l: { id: string }) => l.id === body.leadId) || {};
  return { ok: true, variants: outreach.previewTemplate(body.template, lead, Number(body.n) || 3) };
});

route("POST", /^\/api\/outreach\/approve$/, async (req) => ({ ok: true, items: outreach.approve((await readJson(req)).ids) }));
route("POST", /^\/api\/outreach\/skip$/, async (req) => ({ ok: true, items: outreach.skip((await readJson(req)).ids) }));

// Extension hỏi "có tin nào cần gửi không" → server cắt đúng phần hạn mức còn lại.
route("POST", /^\/api\/outreach\/claim$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, ...outreach.claimSendable({ accountId: body.accountId || null, limit: body.limit }) };
});

route("POST", /^\/api\/outreach\/sent$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, item: outreach.markSent(body.id, { threadUrl: body.threadUrl }) };
});

route("POST", /^\/api\/outreach\/failed$/, async (req) => {
  const body = await readJson(req);
  return { ok: true, item: outreach.markFailed(body.id, body.error) };
});

route("POST", /^\/api\/outreach\/release$/, async () => ({ ok: true, released: outreach.releaseStale() }));

// Gửi thật một tin đã duyệt: xếp vào hàng đợi bridge để extension gửi.
route("POST", /^\/api\/outreach\/send$/, async (req) => {
  const body = await readJson(req);
  if (!body.id) throw new Error("thiếu id tin nhắn");
  return { ok: true, ...(await outreach.queueSend(body.id, { accountId: body.accountId || null })) };
});

route("PATCH", /^\/api\/outreach\/([\w-]+)$/, async (req, [idm]) => ({ ok: true, item: outreach.updateItem(idm, await readJson(req)) }));

route("DELETE", /^\/api\/outreach\/([\w-]+)$/, async (_req, [idm]) => ({ ok: true, removed: outreach.remove(idm) }));
