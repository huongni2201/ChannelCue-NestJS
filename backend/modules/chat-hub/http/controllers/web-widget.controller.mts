import { All, Inject } from "@nestjs/common";
import path from "node:path";
import { DEFAULT_CONFIG } from "../../config.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class WebWidgetController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @All("web/{*path}")
  @Access("open")
  @RawHandler()
  async anyWebWildcard(ctx: RequestContext) {
    const { config, reportError, webChat, WEB_RATE, readUiFile, DIST_DIR } = this.svc;

    const { req, res, url } = ctx;
    const p = ctx.path;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    if (p === "/web/widget.js") {
      const w = config.get().web || DEFAULT_CONFIG.web;
      const script = await readUiFile(path.join(DIST_DIR, "client", "web-widget.js"), res, cors);
      if (script === null) return;
      res.writeHead(200, { ...cors, "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "max-age=300" });
      return res.end(`window.__KC=${JSON.stringify({ name: w.name, color: w.color, greeting: w.greeting }).replace(/</g, "\\u003c")};\n` + script);
    }
    const respond = (status: number, json: unknown) => { res.writeHead(status, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(json)); };
    const isValid = (contactId: string | null): contactId is string => /^[a-z0-9]{16,40}$/.test(String(contactId || ""));
    if (p === "/web/messages" && req.method === "GET") {
      const contactId = url.searchParams.get("code");
      if (!isValid(contactId)) return respond(400, { error: "sai mã" });
      return respond(200, { messages: await webChat.pollMessages(contactId, Number(url.searchParams.get("after")) || 0) });
    }
    if (p === "/web/messages" && req.method === "POST") {
      const ip = ctx.realIp, hits = (WEB_RATE.get(ip) || 0) + 1;
      if (hits > 15) return respond(429, { error: "Anh/chị nhắn nhanh quá, chờ một chút rồi gửi lại nhé." });
      if (hits === 1) setTimeout(() => WEB_RATE.delete(ip), 60e3).unref();
      WEB_RATE.set(ip, hits);
      const m = await ctx.readJson(8192);   // m.text / m.code: tên trường widget gửi lên
      const text = String(m.text || "").trim().slice(0, 1000);
      if (typeof m.code !== "string" || !isValid(m.code) || !text) return respond(400, { error: "Tin trống." });
      if (!webChat.allowToday(ip)) return respond(429, { error: "Hôm nay khung chat đã nhận quá nhiều tin. Anh/chị vui lòng liên hệ shop qua kênh khác." });
      respond(200, { ok: true });
      const messageId = /^[a-z0-9]{8,40}$/.test(String(m.id || "")) ? String(m.id) : undefined;   // widget cũ không gửi mã
      return webChat.receive(m.code, text, undefined, messageId).catch((e) => reportError("web", e.message));
    }
    return respond(404, {});
  }
}
