import path from "node:path";
import { DEFAULT_CONFIG } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerWebWidgetRoutes(router: Router, svc: Pick<AppServices, "config" | "reportError" | "webChat" | "WEB_RATE" | "readUiFile" | "DIST_DIR">) {
  const { config, reportError, webChat, WEB_RATE, readUiFile, DIST_DIR } = svc;
  router.add("*", "/web/*", "public", async (ctx) => {
    const { req, res, url } = ctx;
    const p = ctx.path;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    if (p === "/web/widget.js") {
      const w = config.get().web || DEFAULT_CONFIG.web;
      const script = await readUiFile(path.join(DIST_DIR, "client", "web-widget.js"), res, cors);
      if (script === null) return;
      res.writeHead(200, { ...cors, "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "max-age=300" });
      return res.end(`window.__KC=${JSON.stringify({ ten: w.ten, mau: w.mau, chao: w.chao }).replace(/</g, "\\u003c")};\n` + script);
    }
    const answer = (contactId, j) => { res.writeHead(contactId, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    const isValid = (m) => /^[a-z0-9]{16,40}$/.test(String(m || ""));
    if (p === "/web/tin" && req.method === "GET") {
      const contactId = url.searchParams.get("ma");
      if (!isValid(contactId)) return answer(400, { loi: "sai mã" });
      return answer(200, { tin: webChat.pollMessages(contactId, Number(url.searchParams.get("sau")) || 0).map(({ id, chu: text, anh: images }) => ({ id, chu: text, anh: images })) });
    }
    if (p === "/web/tin" && req.method === "POST") {
      const ip = ctx.realIp, n = (WEB_RATE.get(ip) || 0) + 1;
      if (n > 15) return answer(429, { loi: "Anh/chị nhắn nhanh quá, chờ một chút rồi gửi lại nhé." });
      if (n === 1) setTimeout(() => WEB_RATE.delete(ip), 60e3).unref();
      WEB_RATE.set(ip, n);
      const m = JSON.parse((await ctx.readBody(8192)).toString() || "{}");
      const text = String(m.chu || "").trim().slice(0, 1000);
      if (!isValid(m.ma) || !text) return answer(400, { loi: "Tin trống." });
      answer(200, { ok: true });
      return webChat.receive(m.ma, text).catch((e) => reportError("web", e.message));
    }
    return answer(404, {});
  });
}
