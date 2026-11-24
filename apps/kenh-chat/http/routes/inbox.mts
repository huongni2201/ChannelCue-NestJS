import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

// Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
const staffIdOf = (session) => session.vai === "nv" ? session.id : null;
const canView = (staffId, conversation) => !!conversation && (!staffId || !conversation.assignee || conversation.assignee === staffId);

export function registerInboxRoutes(router: Router, svc: Pick<AppServices, "config" | "knowledgeBase" | "inbox" | "channels" | "recentSends">) {
  const { config, knowledgeBase, inbox, channels, recentSends } = svc;
  router.add("*", "/api/inbox", "any-session", async (ctx) => {
    const { url } = ctx;
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    return ctx.json(200, await inbox.listConversations(String(url.searchParams.get("search") || "").slice(0, 100), 100, staffId));
  });
  router.add("*", "/api/inbox/messages", "any-session", async (ctx) => {
    const { url } = ctx;
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    const key = String(url.searchParams.get("key") || "");
    if (!canView(staffId, await inbox.getConversation(key))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    return ctx.json(200, { conversation: await inbox.getConversation(key), messages: await inbox.listMessages(key), memory: await inbox.readMemory(key) });
  });
  router.add("POST", "/api/inbox/send", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    const { key, text } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const c = await inbox.getConversation(String(key || ""));
    const content = String(text || "").trim();
    if (!c || !content) return ctx.json(400, { loi: "Thiếu cuộc chat hoặc nội dung." });
    if (!canView(staffId, c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const channel = channels.get(c.channel);
    if (!channel) return ctx.json(400, { loi: "Kênh này không gửi tay được." });
    // Cùng cuộc + cùng chữ trong 8 giây (hoặc đang gửi dở) là bấm/Enter lặp → bỏ, không gửi khách hai lần.
    const sendKey = c.key + "\n" + content, previous = recentSends.get(sendKey);
    if (previous && Date.now() - previous < 8000) return ctx.json(200, { trung: true });
    recentSends.set(sendKey, Date.now());
    for (const [k, t] of recentSends) if (Date.now() - t > 60000) recentSends.delete(k);
    try {
      await channel.send(c.contact_id, content, c.kind);
    } catch (e) {
      recentSends.delete(sendKey);
      return ctx.json(400, { loi: "Chưa gửi được: " + e.message });
    }
    await inbox.recordMessage(c.channel, c.contact_id, { role: "nhan_vien", text: content, source: session.ten || "Chủ shop" });
    if (staffId && !c.assignee) await inbox.assign(c.key, staffId);   // nhân viên trả lời cuộc chưa giao → nhận luôn
    await inbox.takeOver(c.key);   // nhân viên đã vào cuộc → bot im trong lúc này
    return ctx.json(200, {});
  });
  router.add("POST", "/api/inbox/memory", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    const { key, memory } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!await inbox.getConversation(String(key || ""))) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!canView(staffId, await inbox.getConversation(String(key)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const existing = await inbox.readMemory(String(key));
    const cleared = Object.fromEntries(Object.keys(existing).filter((k) => !(k in (memory || {}))).map((k) => [k, ""]));   // khoá bị bỏ khỏi form → xoá
    return ctx.json(200, await inbox.saveMemory(String(key), { ...cleared, ...(memory || {}) }));
  });
  router.add("POST", "/api/inbox/takeover", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    const { key, enabled } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    if (!canView(staffId, await inbox.getConversation(String(key)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (enabled) await inbox.takeOver(String(key)); else await inbox.returnToBot(String(key));
    return ctx.json(200, {});
  });
  router.add("POST", /^\/api\/inbox\/(tags|resolved|note)$/, "any-session", async (ctx) => {
    const p = ctx.path;
    const session = ctx.session!;
    const staffId = staffIdOf(session);
    const m = JSON.parse((await ctx.readBody(8000)).toString() || "{}");
    const c = await inbox.getConversation(String(m.key || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!canView(staffId, c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (p.endsWith("/tags")) {
      const ids = [...new Set((m.tags || []).map(String))];
      if (ids.some((id) => !config.get().tags.some((t) => t.id === id))) return ctx.json(400, { loi: "Thẻ đã bị xoá — tải lại trang." });
      await inbox.setTags(c.key, ids);
    }
    else if (p.endsWith("/resolved")) await inbox.setDone(c.key, !!m.resolved);
    else {
      const text = String(m.text || "").trim();
      if (!text) return ctx.json(400, { loi: "Ghi chú trống." });
      await inbox.addNote(c.key, text, session.ten || "Chủ shop");
    }
    return ctx.json(200, {});
  });
  router.add("POST", "/api/inbox/assign", "any-session", async (ctx) => {
    const session = ctx.session!;
    const viewerStaffId = staffIdOf(session);
    const { key, staffId } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const c = await inbox.getConversation(String(key || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    const targetId = staffId ? String(staffId) : null;
    if (targetId && !(config.get().staff || []).some((x) => x.id === targetId)) return ctx.json(400, { loi: "Không có nhân viên này." });
    if (viewerStaffId) {
      const claiming = targetId === viewerStaffId && !c.assignee, releasing = !targetId && c.assignee === viewerStaffId;
      if (!claiming && !releasing) return ctx.json(403, { loi: "Chỉ chủ shop mới chuyển cuộc giữa các nhân viên." });
    }
    await inbox.assign(c.key, targetId);
    return ctx.json(200, {});
  });
  router.add("*", "/api/learning", "owner-only", async (ctx) => {
    return ctx.json(200, { cho: await inbox.listLessons("cho"), thieu: await inbox.listLessons("thieu"), duyet: await inbox.listLessons("duyet") });
  });
  router.add("POST", "/api/learning/review", "owner-only", async (ctx) => {
    const { id, question, answer, status } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!["cho", "duyet", "thieu", "xoa", undefined].includes(status)) return ctx.json(400, { loi: "Trạng thái sai." });
    if (status === "duyet" && !String(answer ?? (await inbox.db.get("SELECT answer FROM learned_answers WHERE id = $1", [id]))?.answer ?? "").trim())
      return ctx.json(400, { loi: "Cần câu trả lời trước khi duyệt." });
    await inbox.editLesson(Number(id), { question, answer, status });
    const approved = await inbox.listLessons("duyet");
    if (approved.length) await knowledgeBase.save("hoi-dap-da-hoc.txt", approved.map((h) => `Hỏi: ${h.question}\nĐáp: ${h.answer}`).join("\n\n"));
    else await knowledgeBase.remove("hoi-dap-da-hoc.txt");
    return ctx.json(200, {});
  });
}
