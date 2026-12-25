import { asError } from "../../../../infrastructure/errors.js";
import { All, Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";
import { postSheet, type PostSheet } from "../../public-api.mjs";
import { markWooWebhook } from "../../domain/woo-catch-up.mjs";

const MAX_FAILURES = 20;   // số lần sai khoá/chữ ký mỗi IP mỗi phút trước khi bị chặn
const LEGACY_SHEET_BYTES = 5e6;   // script Sheet cũ để khoá trong body nên phải đọc trước khi so: cho đọc ít hơn
const sameSecret = (given: unknown, expected: string) => {
  const a = Buffer.from(String(given || "")), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

@ChatHubController("")
export class WebhooksController {
  private readonly failures = new Map<string, number>();   // ip → số lần bị từ chối trong phút này
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  /** Chặn trước khi đọc body với IP vừa bị từ chối quá nhiều. */
  private throttled(ctx: RequestContext) { return (this.failures.get(ctx.realIp) || 0) >= MAX_FAILURES; }

  private countFailure(ctx: RequestContext) {
    const ip = ctx.realIp, count = (this.failures.get(ip) || 0) + 1;
    if (count === 1) setTimeout(() => this.failures.delete(ip), 60e3).unref();
    this.failures.set(ip, count);
  }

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
    if (this.throttled(ctx)) { res.writeHead(429); return res.end(); }
    const body = await ctx.readBody();
    if (!facebookPage.verifySignature(body, req.headers["x-hub-signature-256"])) { this.countFailure(ctx); res.writeHead(403); return res.end(); }
    const handle = await facebookPage.accept(JSON.parse(body.toString() || "{}"));   // ghi trước: 200 rồi Facebook không gửi lại
    res.writeHead(200); res.end("ok");   // trả 200 ngay, Facebook không chờ AI
    return handle().catch((e) => reportError("fb", e.message));
  }

  @Post("webhook/woocommerce")
  @Access("open")
  @RawHandler()
  async postWebhookWoocommerce(ctx: RequestContext) {
    const { db, config, reportError, erp } = this.svc;

    const { req, res } = ctx;
    if (this.throttled(ctx)) { res.writeHead(429); return res.end(); }
    const body = await ctx.readBody();
    const expected = crypto.createHmac("sha256", config.get().woocommerce.secret).update(body).digest("base64");
    const received = String(req.headers["x-wc-webhook-signature"] || "");
    if (!/^\{/.test(body.toString().trim())) { res.writeHead(200); return res.end("ok"); }   // Woo "ping" lúc tạo webhook (form, không ký JSON)
    const signed = received.length === expected.length && crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
    await markWooWebhook(db, signed);
    if (!signed) { this.countFailure(ctx); res.writeHead(403); return res.end("sai chu ky"); }
    try { const order = await erp.receiveWooOrder(JSON.parse(body.toString())); res.writeHead(200); return res.end(order ? "ok " + order.count : "bo qua"); }
    catch (caught) { const e = asError(caught); reportError("woocommerce", e.message); res.writeHead(400); return res.end("error"); }
  }

  @Post("webhook/google-sheet")
  @Access("open")
  @RawHandler()
  async postWebhookGoogleSheet(ctx: RequestContext) {
    const { config, reportError, erp } = this.svc;

    // Script mới gửi khoá ở header: sai thì từ chối mà không đọc body.
    const header = ctx.req.headers["x-sheet-secret"], legacy = header === undefined;
    if (!legacy && !sameSecret(header, config.get().sheetSecret)) return ctx.json(403, { error: "sai mã" });
    if (legacy && this.throttled(ctx)) return ctx.json(429, { error: "Sai mã quá nhiều lần, thử lại sau một phút." });
    if (legacy && Number(ctx.req.headers["content-length"]) > LEGACY_SHEET_BYTES) return ctx.json(413, { error: "Sheet lớn: lấy mã Apps Script mới trong app rồi cài lại." });
    let trusted = !legacy;
    try {
      const { code: secret, kind: kind, key: key, csv } = JSON.parse((await ctx.readBody(legacy ? LEGACY_SHEET_BYTES : 2e7)).toString() || "{}");
      trusted ||= sameSecret(secret, config.get().sheetSecret);
      if (!trusted) { this.countFailure(ctx); return ctx.json(403, { error: "sai mã" }); }
      if (!/^[A-Za-z0-9_-]{20,}#\d+$/.test(String(key || ""))) return ctx.json(400, { error: "thiếu khoá Sheet" });
      return ctx.json(200, { count: await erp.importCsv(String(csv || ""), kind, key) });
    } catch (caught) { if (!trusted) this.countFailure(ctx); const e = asError(caught); reportError("google-sheet", e.message); return ctx.json(400, { error: e.message }); }
  }

  @Post("webhook/post-sheet")
  @Access("open")
  @RawHandler()
  async postWebhookPostSheet(ctx: RequestContext) {
    return this.postSheetCall(ctx, 10e6, (sheet, body) => sheet.sync(JSON.parse(body.toString() || "{}").rows));
  }

  @Post("webhook/post-sheet/media")
  @Access("open")
  @RawHandler()
  async postWebhookPostSheetMedia(ctx: RequestContext) {
    const query = ctx.url.searchParams;
    return this.postSheetCall(ctx, 21 * 1024 * 1024, (sheet, body) => sheet.chunk(Object.fromEntries(query), Number(query.get("offset")), body));
  }

  private async postSheetCall(ctx: RequestContext, maxBytes: number, run: (sheet: PostSheet, body: Buffer) => unknown) {
    const { config, reportError } = this.svc;
    // So khoá trước khi đọc body: người lạ không được đẩy hàng chục MB vào bộ nhớ.
    if (!sameSecret(ctx.req.headers["x-post-sheet-secret"], config.get().postSheetSecret)) return ctx.json(403, { error: "sai mã" });
    const sheet = postSheet();
    if (!sheet) return ctx.json(503, { error: "App đang khởi động, thử lại sau" });
    try { return ctx.json(200, await run(sheet, await ctx.readBody(maxBytes))); }
    catch (caught) { const e = asError(caught); reportError("post-sheet", e.message); return ctx.json(400, { error: e.message }); }
  }

  @All("webhook/zalo-oa")
  @Access("open")
  @RawHandler()
  async anyWebhookZaloOa(ctx: RequestContext) {
    const { reportError, zaloOA } = this.svc;

    const { req, res } = ctx;
    if (this.throttled(ctx)) { res.writeHead(429); return res.end(); }
    const body = await ctx.readBody();
    if (!zaloOA.verifySignature(body, req.headers["x-zevent-signature"])) { this.countFailure(ctx); res.writeHead(403); return res.end(); }
    const handle = await zaloOA.accept(JSON.parse(body.toString() || "{}"));
    res.writeHead(200); res.end("ok");
    return handle().catch((e) => reportError("zalo-oa", e.message));
  }
}
