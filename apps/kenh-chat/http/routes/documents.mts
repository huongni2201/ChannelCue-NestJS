import { extractPdfText, extractDocxText, extractXlsxText } from "../../lib/documents.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerDocumentsRoutes(router: Router, svc: Pick<AppServices, "config" | "knowledgeBase" | "inbox" | "replyEngine">) {
  const { config, knowledgeBase, inbox, replyEngine } = svc;
  router.add("POST", "/api/documents/pdf", "owner-only", async (ctx) => {
    const { url } = ctx;
    let text;
    try {
      text = await extractPdfText(await ctx.readBody(60e6));
    } catch {
      return ctx.json(400, { loi: "Tệp không đọc được như PDF (hỏng, có mật khẩu, hoặc không phải PDF)." });
    }
    if (text.replace(/\s/g, "").length < 50) {
      return ctx.json(400, { loi: "PDF này là ảnh chụp (không có lớp chữ). Hãy dùng bản PDF xuất từ Word/Excel." });
    }
    const name = await knowledgeBase.save(String(url.searchParams.get("name") || "tai-lieu").replace(/\.pdf$/i, ""), text);
    return ctx.json(200, { name, chars: text.length });
  });
  router.add("POST", "/api/documents/office", "owner-only", async (ctx) => {
    const { url } = ctx;
    const originalName = String(url.searchParams.get("name") || "tai-lieu"), excel = /\.xlsx$/i.test(originalName);
    let text;
    try {
      const file = await ctx.readBody(60e6);
      text = excel ? extractXlsxText(file) : extractDocxText(file);
    } catch {
      return ctx.json(400, { loi: "Không đọc được tệp. Chỉ nhận .docx/.xlsx — tệp .doc/.xls đời cũ hãy mở bằng Word/Excel rồi Lưu thành .docx/.xlsx." });
    }
    if (text.replace(/\s/g, "").length < 10) return ctx.json(400, { loi: "Tệp không có chữ để đọc." });
    const name = await knowledgeBase.save(originalName.replace(/\.(docx|xlsx)$/i, ""), text);
    return ctx.json(200, { name, chars: text.length });
  });
  router.add("POST", "/api/documents", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody()).toString() || "{}");
    let text = String(m.text || "");
    // Lấy nội dung trang web qua RevidAPI (bóc sẵn chữ, không cần AI đọc trang).
    if (m.url) {
      const r = await fetch(config.get().apiBaseUrl + "/v1/website/crawl", { method: "POST",
        headers: { Authorization: "Bearer " + config.get().apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ url: m.url, mode: "article" }) });   // web chỉ trả links, không có chữ
      const j = await r.json().catch(() => ({}));
      text = j.markdown || j.content || j.text || j?.data?.markdown || j?.data?.content || "";
      if (!text) return ctx.json(400, { loi: j?.error?.message || "Không đọc được trang này." });
    }
    if (!text.trim()) return ctx.json(400, { loi: "Tài liệu trống." });
    return ctx.json(200, { name: await knowledgeBase.save(m.name || (m.url ? new URL(m.url).hostname : "tai-lieu"), text) });
  });
  router.add("POST", "/api/documents/delete", "owner-only", async (ctx) => {
    await knowledgeBase.remove(JSON.parse((await ctx.readBody(4096)).toString()).name); return ctx.json(200, {});
  });
  router.add("POST", "/api/bot-test", "owner-only", async (ctx) => {
    const { text } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const contactId = "quan-tri-" + Date.now();   // mỗi lần thử là một cuộc mới, không lẫn lịch sử
    const reply = await replyEngine.reply("thu", contactId, text, { conversationName: "Thử bot" });
    const last = await inbox.db.get("SELECT role, source FROM messages WHERE conversation_key = $1 ORDER BY id DESC LIMIT 1", ["thu:" + contactId]);
    await inbox.db.exec("DELETE FROM messages WHERE conversation_key = $1", ["thu:" + contactId]);
    await inbox.db.exec("DELETE FROM conversations WHERE key = $1", ["thu:" + contactId]);
    return ctx.json(200, { reply, sources: last?.role === "bot" ? String(last.source || "").split(", ").filter(Boolean) : [] });
  });
}
