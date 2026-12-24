import { asError } from "../../../../infrastructure/errors.js";
import { All, Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController("")
export class WebhooksController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @All("webhook/facebook")
  @Access("open")
  @RawHandler()
  async anyWebhookFacebook(ctx: RequestContext) {
    const { reportError, facebookPage } = this.svc;

    const { req, res, url } = ctx;
    if (req.method === "GET") {
      const challenge = facebookPage.verifyWebhook(url.searchParams);
      res.writeHead(challenge ? 200 : 403); return res.end(challenge || "sai mã xác minh");
    }
    const body = await ctx.readBody();
    if (!facebookPage.verifySignature(body, req.headers["x-hub-signature-256"])) { res.writeHead(403); return res.end(); }
    const handle = await facebookPage.accept(JSON.parse(body.toString() || "{}"));   // ghi trước: 200 rồi Facebook không gửi lại
    res.writeHead(200); res.end("ok");   // trả 200 ngay, Facebook không chờ AI
    return handle().catch((e) => reportError("fb", e.message));
  }

  @Post("webhook/woocommerce")
  @Access("open")
  @RawHandler()
  async postWebhookWoocommerce(ctx: RequestContext) {
    const { config, reportError, erp } = this.svc;

    const { req, res } = ctx;
    const body = await ctx.readBody();
    const expected = crypto.createHmac("sha256", config.get().woocommerce.secret).update(body).digest("base64");
    const received = String(req.headers["x-wc-webhook-signature"] || "");
    if (!/^\{/.test(body.toString().trim())) { res.writeHead(200); return res.end("ok"); }   // Woo "ping" lúc tạo webhook (form, không ký JSON)
    if (received.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) { res.writeHead(403); return res.end("sai chu ky"); }
    try { const order = await erp.receiveWooOrder(JSON.parse(body.toString())); res.writeHead(200); return res.end(order ? "ok " + order.so : "bo qua"); }
    catch (caught) { const e = asError(caught); reportError("woocommerce", e.message); res.writeHead(400); return res.end("loi"); }
  }

  @Post("webhook/google-sheet")
  @Access("open")
  @RawHandler()
  async postWebhookGoogleSheet(ctx: RequestContext) {
    const { config, reportError, erp } = this.svc;

    try {
      const { ma: secret, loai: kind, khoa: key, csv } = JSON.parse((await ctx.readBody(2e7)).toString() || "{}");
      const given = Buffer.from(String(secret || "")), expected = Buffer.from(config.get().sheetSecret);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return ctx.json(403, { loi: "sai mã" });
      if (!/^[A-Za-z0-9_-]{20,}#\d+$/.test(String(key || ""))) return ctx.json(400, { loi: "thiếu khoá Sheet" });
      return ctx.json(200, { so: await erp.importCsv(String(csv || ""), kind, key) });
    } catch (caught) { const e = asError(caught); reportError("google-sheet", e.message); return ctx.json(400, { loi: e.message }); }
  }

  @All("webhook/zalo-oa")
  @Access("open")
  @RawHandler()
  async anyWebhookZaloOa(ctx: RequestContext) {
    const { reportError, zaloOA } = this.svc;

    const { req, res } = ctx;
    const body = await ctx.readBody();
    if (!zaloOA.verifySignature(body, req.headers["x-zevent-signature"])) { res.writeHead(403); return res.end(); }
    const handle = await zaloOA.accept(JSON.parse(body.toString() || "{}"));
    res.writeHead(200); res.end("ok");
    return handle().catch((e) => reportError("zalo-oa", e.message));
  }
}
