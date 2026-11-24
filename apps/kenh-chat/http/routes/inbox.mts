import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerInboxRoutes(router: Router, svc: Pick<AppServices, "config" | "knowledgeBase" | "inbox" | "channels" | "recentSends">) {
  const { config, knowledgeBase, inbox, channels, recentSends } = svc;
  router.add("*", "/api/hop-thu", "any-session", async (ctx) => {
    const { url } = ctx;
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    return ctx.json(200, await inbox.listConversations(String(url.searchParams.get("tim") || "").slice(0, 100), 100, staffId));
  });
  router.add("*", "/api/hop-thu/tin", "any-session", async (ctx) => {
    const { url } = ctx;
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const canView = (c) => !!c && (!staffId || !c.giao || c.giao === staffId);
    const key = String(url.searchParams.get("khoa") || "");
    if (!canView(await inbox.getConversation(key))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    return ctx.json(200, { cuoc: await inbox.getConversation(key), tin: await inbox.listMessages(key), nho: await inbox.readMemory(key) });
  });
  router.add("POST", "/api/hop-thu/gui", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const canView = (c) => !!c && (!staffId || !c.giao || c.giao === staffId);
    const { khoa: key, chu: text } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const c = await inbox.getConversation(String(key || ""));
    const content = String(text || "").trim();
    if (!c || !content) return ctx.json(400, { loi: "Thiếu cuộc chat hoặc nội dung." });
    if (!canView(c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const channel = channels.get(c.kenh);
    if (!channel) return ctx.json(400, { loi: "Kênh này không gửi tay được." });
    // Cùng cuộc + cùng chữ trong 8 giây (hoặc đang gửi dở) là bấm/Enter lặp → bỏ, không gửi khách hai lần.
    const dauVet = c.khoa + "\n" + content, previous = recentSends.get(dauVet);
    if (previous && Date.now() - previous < 8000) return ctx.json(200, { trung: true });
    recentSends.set(dauVet, Date.now());
    for (const [k, t] of recentSends) if (Date.now() - t > 60000) recentSends.delete(k);
    try {
      await channel.send(c.ma, content, c.loai);
    } catch (e) {
      recentSends.delete(dauVet);
      return ctx.json(400, { loi: "Chưa gửi được: " + e.message });
    }
    await inbox.recordMessage(c.kenh, c.ma, { vai: "nhan_vien", chu: content, nguon: session.ten || "Chủ shop" });
    if (staffId && !c.giao) await inbox.assign(c.khoa, staffId);   // nhân viên trả lời cuộc chưa giao → nhận luôn
    await inbox.takeOver(c.khoa);   // nhân viên đã vào cuộc → bot im trong lúc này
    return ctx.json(200, {});
  });
  router.add("POST", "/api/hop-thu/ghi-nho", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const canView = (c) => !!c && (!staffId || !c.giao || c.giao === staffId);
    const { khoa: key, nho: memory } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!await inbox.getConversation(String(key || ""))) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!canView(await inbox.getConversation(String(key)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const cu = await inbox.readMemory(String(key));
    const xoa = Object.fromEntries(Object.keys(cu).filter((k) => !(k in (memory || {}))).map((k) => [k, ""]));
    return ctx.json(200, await inbox.saveMemory(String(key), { ...xoa, ...(memory || {}) }));
  });
  router.add("POST", "/api/hop-thu/tiep-quan", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const canView = (c) => !!c && (!staffId || !c.giao || c.giao === staffId);
    const { khoa: key, bat: enabled } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    if (!canView(await inbox.getConversation(String(key)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (enabled) await inbox.takeOver(String(key)); else await inbox.returnToBot(String(key));
    return ctx.json(200, {});
  });
  router.add("POST", /^\/api\/hop-thu\/(the|xong|ghi-chu)$/, "any-session", async (ctx) => {
    const p = ctx.path;
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const canView = (c) => !!c && (!staffId || !c.giao || c.giao === staffId);
    const m = JSON.parse((await ctx.readBody(8000)).toString() || "{}");
    const c = await inbox.getConversation(String(m.khoa || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!canView(c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (p.endsWith("/the")) {
      const ids = [...new Set((m.the || []).map(String))];
      if (ids.some((id) => !config.get().the.some((t) => t.id === id))) return ctx.json(400, { loi: "Thẻ đã bị xoá — tải lại trang." });
      await inbox.setTags(c.khoa, ids);
    }
    else if (p.endsWith("/xong")) await inbox.setDone(c.khoa, !!m.xong);
    else {
      const text = String(m.chu || "").trim();
      if (!text) return ctx.json(400, { loi: "Ghi chú trống." });
      await inbox.addNote(c.khoa, text, session.ten || "Chủ shop");
    }
    return ctx.json(200, {});
  });
  router.add("POST", "/api/hop-thu/giao", "any-session", async (ctx) => {
    const session = ctx.session!;
    const nvId = session.vai === "nv" ? session.id : null;
    const { khoa: key, nv: staffId } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const c = await inbox.getConversation(String(key || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    const dich = staffId ? String(staffId) : null;
    if (dich && !(config.get().nhanVien || []).some((x) => x.id === dich)) return ctx.json(400, { loi: "Không có nhân viên này." });
    if (nvId) {
      const nhan = dich === nvId && !c.giao, answer = !dich && c.giao === nvId;
      if (!nhan && !answer) return ctx.json(403, { loi: "Chỉ chủ shop mới chuyển cuộc giữa các nhân viên." });
    }
    await inbox.assign(c.khoa, dich);
    return ctx.json(200, {});
  });
  router.add("*", "/api/hoc", "owner-only", async (ctx) => {
    return ctx.json(200, { cho: await inbox.listLessons("cho"), thieu: await inbox.listLessons("thieu"), duyet: await inbox.listLessons("duyet") });
  });
  router.add("POST", "/api/hoc/sua", "owner-only", async (ctx) => {
    const { id, hoi: question, tra: answer, trang: status } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!["cho", "duyet", "thieu", "xoa", undefined].includes(status)) return ctx.json(400, { loi: "Trạng thái sai." });
    if (status === "duyet" && !String(answer ?? (await inbox.db.get("SELECT tra FROM hoc WHERE id = $1", [id]))?.tra ?? "").trim())
      return ctx.json(400, { loi: "Cần câu trả lời trước khi duyệt." });
    await inbox.editLesson(Number(id), { hoi: question, tra: answer, trang: status });
    const list = await inbox.listLessons("duyet");
    if (list.length) await knowledgeBase.save("hoi-dap-da-hoc.txt", list.map((h) => `Hỏi: ${h.hoi}\nĐáp: ${h.tra}`).join("\n\n"));
    else await knowledgeBase.remove("hoi-dap-da-hoc.txt");
    return ctx.json(200, {});
  });
}
