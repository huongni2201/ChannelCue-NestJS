import crypto from "node:crypto";
import { Inject, Post } from "@nestjs/common";
import { http, jsonBody } from "../../lib/http.mjs";
import { extractPdfText, extractDocxText, extractXlsxText } from "../../lib/documents.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";
import type { ReplyTrace } from "../../domain/reply-engine.mjs";

/** Tên mặc định của một trang web: tên miền + đường dẫn, để trang sau không đè trang trước. */
function pageName(url: string) {
  const u = new URL(url);
  let rest = u.pathname + u.search;
  try { rest = decodeURI(rest); } catch { /* mã hoá hỏng thì giữ nguyên */ }
  const name = (u.hostname + rest).replace(/\/+$/, "").replace(/[^\p{L}\p{N}._-]+/gu, "-");
  // save() cắt tên ở 80 ký tự: địa chỉ dài thì thêm mã băm để hai trang không trùng tên.
  return name.length <= 70 ? name : name.slice(0, 60) + "-" + crypto.createHash("sha1").update(url).digest("hex").slice(0, 8);
}

@ChatHubController()
export class DocumentsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/documents/pdf")
  @Access("public")
  @RawHandler()
  async postApiDocumentsPdf(ctx: RequestContext) {
    const { knowledgeBase } = this.svc;
    const { url } = ctx;
    let text;
    try {
      text = await extractPdfText(await ctx.readBody(60e6));
    } catch {
      return ctx.json(400, { error: "Tệp không đọc được như PDF (hỏng, có mật khẩu, hoặc không phải PDF)." });
    }
    if (text.replace(/\s/g, "").length < 50) {
      return ctx.json(400, { error: "PDF này là ảnh chụp (không có lớp chữ). Hãy dùng bản PDF xuất từ Word/Excel." });
    }
    const saved = await knowledgeBase.save(String(url.searchParams.get("name") || "document"), text);
    return ctx.json(200, { ...saved, chars: text.length });
  }

  @Post("api/documents/office")
  @Access("public")
  @RawHandler()
  async postApiDocumentsOffice(ctx: RequestContext) {
    const { knowledgeBase } = this.svc;
    const { url } = ctx;
    const originalName = String(url.searchParams.get("name") || "document"), excel = /\.xlsx$/i.test(originalName);
    let text;
    try {
      const file = await ctx.readBody(60e6);
      text = excel ? await extractXlsxText(file) : extractDocxText(file);
    } catch {
      return ctx.json(400, { error: "Không đọc được tệp. Chỉ nhận .docx/.xlsx — tệp .doc/.xls đời cũ hãy mở bằng Word/Excel rồi Lưu thành .docx/.xlsx." });
    }
    if (text.replace(/\s/g, "").length < 10) return ctx.json(400, { error: "Tệp không có chữ để đọc." });
    const saved = await knowledgeBase.save(originalName, text);
    return ctx.json(200, { ...saved, chars: text.length });
  }

  @Post("api/documents")
  @Access("public")
  @RawHandler()
  async postApiDocuments(ctx: RequestContext) {
    const { config, knowledgeBase } = this.svc;
    const m = await ctx.readJson();
    const url = String(m.url || "");
    let text = String(m.text || "");
    if (url && text.trim()) return ctx.json(400, { error: "Chỉ điền một trong hai: chữ dán hoặc địa chỉ trang web." });
    // Lấy nội dung trang web qua RevidAPI (bóc sẵn chữ, không cần AI đọc trang).
    if (url) {
      const r = await http.post(config.get().apiBaseUrl + "/v1/website/crawl", { url, mode: "article" },   // web chỉ trả links, không có chữ
        { headers: { Authorization: "Bearer " + config.get().apiKey }, timeout: 120e3 });
      const j = jsonBody(r);
      text = j.markdown || j.content || j.text || j?.data?.markdown || j?.data?.content || "";
      if (!text) return ctx.json(400, { error: j?.error?.message || "Không đọc được trang này." });
    }
    if (!text.trim()) return ctx.json(400, { error: "Tài liệu trống." });
    return ctx.json(200, await knowledgeBase.save(String(m.name || (url ? pageName(url) : "document")), text));
  }

  @Post("api/documents/delete")
  @Access("public")
  @RawHandler()
  async postApiDocumentsDelete(ctx: RequestContext) {
    const { knowledgeBase } = this.svc;
    const { name } = await ctx.readJson(4096);
    if (typeof name !== "string" || !name) return ctx.json(400, { error: "Thiếu tên tài liệu." });
    await knowledgeBase.remove(name); return ctx.json(200, {});
  }

  @Post("api/bot-test")
  @Access("public")
  @RawHandler()
  async postApiBotTest(ctx: RequestContext) {
    const { inbox, replyEngine } = this.svc;
    const text = String((await ctx.readJson(2e4)).text || "");
    const contactId = "quan-tri-" + Date.now();   // mỗi lần thử là một cuộc mới, không lẫn lịch sử
    const trace: ReplyTrace = {};
    const reply = await replyEngine.reply("sandbox", contactId, text, { conversationName: "Thử bot", trace });
    const last = await inbox.db.get("SELECT role, source FROM messages WHERE conversation_key = $1 ORDER BY id DESC LIMIT 1", ["sandbox:" + contactId]);
    await inbox.db.exec("DELETE FROM messages WHERE conversation_key = $1", ["sandbox:" + contactId]);
    await inbox.db.exec("DELETE FROM conversations WHERE key = $1", ["sandbox:" + contactId]);
    return ctx.json(200, { reply, sources: last?.role === "bot" ? String(last.source || "").split(", ").filter(Boolean) : [], reason: trace.reason || "", passages: trace.passages || [] });
  }
}
