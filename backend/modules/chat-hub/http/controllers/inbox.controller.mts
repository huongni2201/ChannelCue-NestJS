import { asError } from "../../../../infrastructure/errors.js";
import { All, Inject, Post } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";
import { isRecord } from "../../config.mjs";

// Lỗi từ đường truyền (hoặc kênh báo `unsure`): không biết tin đã tới khách chưa.
const maybeSent = (e: import("../../../../infrastructure/errors.js").TaskError & { isAxiosError?: boolean }) =>
  !!(e.unsure || e.isAxiosError || e.code != null || ["TypeError", "TimeoutError", "AbortError"].includes(e.name));

@ChatHubController()
export class InboxController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @All("api/inbox")
  @Access("public")
  @RawHandler()
  async anyApiInbox(ctx: RequestContext) {
    const { inbox } = this.svc;

    const { url } = ctx;
    return ctx.json(200, await inbox.listConversations(String(url.searchParams.get("search") || "").slice(0, 100), Math.min(1000, Math.max(100, Number(url.searchParams.get("limit")) || 100)),
      null, String(url.searchParams.get("filter") || "").slice(0, 20), String(url.searchParams.get("tag") || "").slice(0, 40)));
  }

  @All("api/inbox/messages")
  @Access("public")
  @RawHandler()
  async anyApiInboxMessages(ctx: RequestContext) {
    const { inbox } = this.svc;

    const { url } = ctx;
    const key = String(url.searchParams.get("key") || "");
    const conversation = await inbox.getConversation(key);
    if (!conversation) return ctx.json(404, { error: "Không có cuộc chat này." });
    return ctx.json(200, { conversation, messages: await inbox.listMessages(key), memory: await inbox.readMemory(key) });
  }

  // Đánh dấu đã đọc tách khỏi GET: chỉ khi có người đang xem, không phải mỗi nhịp làm mới.
  @Post("api/inbox/read")
  @Access("public")
  @RawHandler()
  async postApiInboxRead(ctx: RequestContext) {
    const { inbox } = this.svc;

    const { key } = await ctx.readJson(4096);
    await inbox.markRead(String(key || ""));
    return ctx.json(200, {});
  }

  @Post("api/inbox/send")
  @Access("public")
  @RawHandler()
  async postApiInboxSend(ctx: RequestContext) {
    const { inbox, channels, recentSends } = this.svc;

    const { key, text } = await ctx.readJson(2e4);
    const c = await inbox.getConversation(String(key || ""));
    const content = String(text || "").trim();
    if (!c || !content) return ctx.json(400, { error: "Thiếu cuộc chat hoặc nội dung." });
    const channel = channels.get(c.channel);
    if (!channel) return ctx.json(400, { error: "Kênh này không gửi tay được." });
    // Cùng cuộc + cùng chữ đang gửi dở (mốc Infinity), hoặc vừa gửi xong chưa đầy 8 giây, là bấm/Enter lặp.
    const sendKey = c.key + "\n" + content, previous = recentSends.get(sendKey);
    // Đang gửi dở thì chưa biết kết quả: không được báo "đã gửi".
    if (previous === Infinity) return ctx.json(409, { error: "Tin này đang gửi, đợi một chút." });
    if (previous && Date.now() - previous < 8000) return ctx.json(200, { duplicate: true });
    recentSends.set(sendKey, Infinity);
    for (const [k, t] of recentSends) if (Date.now() - t > 60000) recentSends.delete(k);
    let done: ((keep: boolean) => Promise<unknown>) | undefined;
    try {
      done = await inbox.takeOverForSend(c.key);   // người đã vào cuộc → bot im, kể cả trong lúc đang gửi
      await channel.send(c.contact_id, content, c.kind, true);
      recentSends.set(sendKey, Date.now());
      await done(true);
    } catch (caught) {
      const e = asError(caught);
      recentSends.delete(sendKey);
      await done?.(maybeSent(e));
      return ctx.json(400, { error: "Chưa gửi được: " + e.message });
    }
    try {
      await inbox.recordMessage(c.channel, c.contact_id, { role: "staff", text: content, source: "Chủ shop" });
    } catch (caught) {
      // Khách đã nhận: báo "chưa gửi" sẽ làm người dùng gửi lần hai.
      return ctx.json(200, { warning: "Đã gửi nhưng chưa ghi được vào hộp thư: " + asError(caught).message });
    }
    return ctx.json(200, {});
  }

  @Post("api/inbox/memory")
  @Access("public")
  @RawHandler()
  async postApiInboxMemory(ctx: RequestContext) {
    const { inbox } = this.svc;

    const { key, memory, known } = await ctx.readJson(2e4);
    // Thiếu `memory` không được hiểu là xoá hết ghi nhớ.
    if (!isRecord(memory)) return ctx.json(400, { error: "Thiếu nội dung ghi nhớ." });
    if (!await inbox.getConversation(String(key || ""))) return ctx.json(404, { error: "Không có cuộc chat này." });
    const existing = await inbox.readMemory(String(key));
    // Chỉ xoá khoá người sửa đã thấy (`known`): mục bot vừa ghi thêm trong lúc form mở được giữ.
    const shown = Array.isArray(known) ? known.map(String) : Object.keys(existing);
    const cleared = Object.fromEntries(shown.filter((k) => k in existing && !(k in memory)).map((k) => [k, ""]));
    return ctx.json(200, await inbox.saveMemory(String(key), { ...cleared, ...memory }));
  }

  @Post("api/inbox/takeover")
  @Access("public")
  @RawHandler()
  async postApiInboxTakeover(ctx: RequestContext) {
    const { inbox } = this.svc;

    const { key, enabled } = await ctx.readJson(4096);
    if (enabled) await inbox.takeOver(String(key)); else await inbox.returnToBot(String(key));
    return ctx.json(200, {});
  }

  @Post(["api/inbox/tags","api/inbox/resolved","api/inbox/note"])
  @Access("public")
  @RawHandler()
  async postApiInboxTags(ctx: RequestContext) {
    const { config, inbox } = this.svc;

    const p = ctx.path;
    const m = await ctx.readJson(8000);
    const c = await inbox.getConversation(String(m.key || ""));
    if (!c) return ctx.json(404, { error: "Không có cuộc chat này." });
    if (p.endsWith("/tags")) {
      if (!Array.isArray(m.tags)) return ctx.json(400, { error: "Thiếu danh sách thẻ." });
      const ids = [...new Set<string>(m.tags.map(String))];
      if (ids.some((id) => !config.get().tags.some((t: { id: string }) => t.id === id))) return ctx.json(400, { error: "Thẻ đã bị xoá — tải lại trang." });
      await inbox.setTags(c.key, ids);
    }
    else if (p.endsWith("/resolved")) await inbox.setDone(c.key, !!m.resolved);
    else {
      const text = String(m.text || "").trim();
      if (!text) return ctx.json(400, { error: "Ghi chú trống." });
      await inbox.addNote(c.key, text, "Chủ shop");
    }
    return ctx.json(200, {});
  }

  @Post("api/inbox/assign")
  @Access("public")
  @RawHandler()
  async postApiInboxAssign(ctx: RequestContext) {
    const { config, inbox } = this.svc;

    const { key, staffId } = await ctx.readJson(4096);
    const c = await inbox.getConversation(String(key || ""));
    if (!c) return ctx.json(404, { error: "Không có cuộc chat này." });
    const targetId = staffId ? String(staffId) : null;
    if (targetId && !(config.get().staff || []).some((x: { id: string }) => x.id === targetId)) return ctx.json(400, { error: "Không có nhân viên này." });
    await inbox.assign(c.key, targetId);
    return ctx.json(200, {});
  }

  @All("api/learning")
  @Access("public")
  @RawHandler()
  async anyApiLearning(ctx: RequestContext) {
    const { inbox } = this.svc;

    return ctx.json(200, { pending: await inbox.listLessons("pending"), missing: await inbox.listLessons("missing"), approved: await inbox.listLessons("approved") });
  }

  @Post("api/learning/review")
  @Access("public")
  @RawHandler()
  async postApiLearningReview(ctx: RequestContext) {
    const { knowledgeBase, inbox } = this.svc;

    const m = await ctx.readJson(2e4);
    const { id, status } = m, question = typeof m.question === "string" ? m.question : undefined, answer = typeof m.answer === "string" ? m.answer : undefined;
    if (status !== undefined && !(typeof status === "string" && ["pending", "approved", "missing", "deleted"].includes(status))) return ctx.json(400, { error: "Trạng thái sai." });
    if (status === "approved" && !String(answer ?? (await inbox.db.get("SELECT answer FROM learned_answers WHERE id = $1", [id]))?.answer ?? "").trim())
      return ctx.json(400, { error: "Cần câu trả lời trước khi duyệt." });
    await inbox.editLesson(Number(id), { question, answer, status });
    const approved = await inbox.approvedLessons();
    if (approved.length) await knowledgeBase.save("learned-answers.txt", approved.map((h) => `Hỏi: ${h.question}\nĐáp: ${h.answer}`).join("\n\n"));
    else await knowledgeBase.remove("learned-answers.txt");
    return ctx.json(200, {});
  }
}
