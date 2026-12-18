import { route, readJson } from "../router.js";
import { getDb } from "../../../../infrastructure/store.js";
import * as inbox from "../../social/inbox.js";
import * as commentRules from "../../social/comment-rules.js";
import { postFunnel } from "../../social/post-report.js";

// Routes /api: inbox. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/inbox$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  return inbox.listInbox({ platform: q.get("platform") || "", status: q.get("status") || "", accountId: q.get("accountId") || "" });
});

route("GET", /^\/api\/inbox\/post-report$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  const raw = Number(q.get("days") ?? 30);
  const days = Number.isFinite(raw) && raw > 0 ? Math.min(365, Math.floor(raw)) : 30;
  const d = getDb();
  return postFunnel(d.posts || [], d.inbox || [], d.leads || [], Date.now() - days * 86400_000);
});

route("POST", /^\/api\/inbox\/refresh\/([\w-]+)$/, async (_r, [aid]) => inbox.refreshAccount(aid));
route("PATCH", /^\/api\/inbox\/([\w-]+)$/, async (req, [iid]) => inbox.updateItem(iid, await readJson(req)));
route("POST", /^\/api\/inbox\/([\w-]+)\/suggest$/, async (_r, [iid]) => inbox.suggestReply(iid));
route("POST", /^\/api\/inbox\/([\w-]+)\/reply$/, async (req, [iid]) => inbox.sendReply(iid, (await readJson(req)).text));

route("GET", /^\/api\/comment-rules$/, async () => commentRules.listRules());
route("POST", /^\/api\/comment-rules$/, async (req) => commentRules.saveRule(await readJson(req)));
route("DELETE", /^\/api\/comment-rules\/([\w-]+)$/, async (_r, [rid]) => commentRules.deleteRule(rid));
