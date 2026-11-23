import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerInboxRoutes(router: Router, svc: AppServices) {
  const { config, knowledgeBase, inbox, channels, recentSends } = svc;
  router.add("*", "/api/hop-thu", "any-session", async (ctx) => {
    const { url } = ctx;
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    return ctx.json(200, await inbox.listConversations(String(url.searchParams.get("tim") || "").slice(0, 100), 100, nvId));
  });
  router.add("*", "/api/hop-thu/tin", "any-session", async (ctx) => {
    const { url } = ctx;
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const duocXem = (c) => !!c && (!nvId || !c.giao || c.giao === nvId);
    const khoa = String(url.searchParams.get("khoa") || "");
    if (!duocXem(await inbox.getConversation(khoa))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    return ctx.json(200, { cuoc: await inbox.getConversation(khoa), tin: await inbox.listMessages(khoa), nho: await inbox.readMemory(khoa) });
  });
  router.add("POST", "/api/hop-thu/gui", "any-session", async (ctx) => {
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const duocXem = (c) => !!c && (!nvId || !c.giao || c.giao === nvId);
    const { khoa, chu } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const c = await inbox.getConversation(String(khoa || ""));
    const noiDung = String(chu || "").trim();
    if (!c || !noiDung) return ctx.json(400, { loi: "Thiếu cuộc chat hoặc nội dung." });
    if (!duocXem(c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const kenh = channels.get(c.kenh);
    if (!kenh) return ctx.json(400, { loi: "Kênh này không gửi tay được." });
    // Cùng cuộc + cùng chữ trong 8 giây (hoặc đang gửi dở) là bấm/Enter lặp → bỏ, không gửi khách hai lần.
    const dauVet = c.khoa + "\n" + noiDung, truoc = recentSends.get(dauVet);
    if (truoc && Date.now() - truoc < 8000) return ctx.json(200, { trung: true });
    recentSends.set(dauVet, Date.now());
    for (const [k, t] of recentSends) if (Date.now() - t > 60000) recentSends.delete(k);
    try {
      await kenh.send(c.ma, noiDung, c.loai);
    } catch (e) {
      recentSends.delete(dauVet);
      return ctx.json(400, { loi: "Chưa gửi được: " + e.message });
    }
    await inbox.recordMessage(c.kenh, c.ma, { vai: "nhan_vien", chu: noiDung, nguon: toi.ten || "Chủ shop" });
    if (nvId && !c.giao) await inbox.assign(c.khoa, nvId);   // nhân viên trả lời cuộc chưa giao → nhận luôn
    await inbox.takeOver(c.khoa);   // nhân viên đã vào cuộc → bot im trong lúc này
    return ctx.json(200, {});
  });
  router.add("POST", "/api/hop-thu/ghi-nho", "any-session", async (ctx) => {
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const duocXem = (c) => !!c && (!nvId || !c.giao || c.giao === nvId);
    const { khoa, nho } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!await inbox.getConversation(String(khoa || ""))) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!duocXem(await inbox.getConversation(String(khoa)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    const cu = await inbox.readMemory(String(khoa));
    const xoa = Object.fromEntries(Object.keys(cu).filter((k) => !(k in (nho || {}))).map((k) => [k, ""]));
    return ctx.json(200, await inbox.saveMemory(String(khoa), { ...xoa, ...(nho || {}) }));
  });
  router.add("POST", "/api/hop-thu/tiep-quan", "any-session", async (ctx) => {
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const duocXem = (c) => !!c && (!nvId || !c.giao || c.giao === nvId);
    const { khoa, bat } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    if (!duocXem(await inbox.getConversation(String(khoa)))) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (bat) await inbox.takeOver(String(khoa)); else await inbox.returnToBot(String(khoa));
    return ctx.json(200, {});
  });
  router.add("POST", /^\/api\/hop-thu\/(the|xong|ghi-chu)$/, "any-session", async (ctx) => {
    const p = ctx.path;
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    // Nhân viên chỉ mở được cuộc của mình hoặc cuộc chưa giao ai.
    const duocXem = (c) => !!c && (!nvId || !c.giao || c.giao === nvId);
    const m = JSON.parse((await ctx.readBody(8000)).toString() || "{}");
    const c = await inbox.getConversation(String(m.khoa || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    if (!duocXem(c)) return ctx.json(403, { loi: "Cuộc này đã giao cho nhân viên khác." });
    if (p.endsWith("/the")) {
      const ids = [...new Set((m.the || []).map(String))];
      if (ids.some((id) => !config.get().the.some((t) => t.id === id))) return ctx.json(400, { loi: "Thẻ đã bị xoá — tải lại trang." });
      await inbox.setTags(c.khoa, ids);
    }
    else if (p.endsWith("/xong")) await inbox.setDone(c.khoa, !!m.xong);
    else {
      const chu = String(m.chu || "").trim();
      if (!chu) return ctx.json(400, { loi: "Ghi chú trống." });
      await inbox.addNote(c.khoa, chu, toi.ten || "Chủ shop");
    }
    return ctx.json(200, {});
  });
  router.add("POST", "/api/hop-thu/giao", "any-session", async (ctx) => {
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
    const { khoa, nv } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const c = await inbox.getConversation(String(khoa || ""));
    if (!c) return ctx.json(404, { loi: "Không có cuộc chat này." });
    const dich = nv ? String(nv) : null;
    if (dich && !(config.get().nhanVien || []).some((x) => x.id === dich)) return ctx.json(400, { loi: "Không có nhân viên này." });
    if (nvId) {
      const nhan = dich === nvId && !c.giao, tra = !dich && c.giao === nvId;
      if (!nhan && !tra) return ctx.json(403, { loi: "Chỉ chủ shop mới chuyển cuộc giữa các nhân viên." });
    }
    await inbox.assign(c.khoa, dich);
    return ctx.json(200, {});
  });
  router.add("*", "/api/hoc", "owner-only", async (ctx) => {
    return ctx.json(200, { cho: await inbox.listLessons("cho"), thieu: await inbox.listLessons("thieu"), duyet: await inbox.listLessons("duyet") });
  });
  router.add("POST", "/api/hoc/sua", "owner-only", async (ctx) => {
    const { id, hoi, tra, trang } = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    if (!["cho", "duyet", "thieu", "xoa", undefined].includes(trang)) return ctx.json(400, { loi: "Trạng thái sai." });
    if (trang === "duyet" && !String(tra ?? (await inbox.db.get("SELECT tra FROM hoc WHERE id = $1", [id]))?.tra ?? "").trim())
      return ctx.json(400, { loi: "Cần câu trả lời trước khi duyệt." });
    await inbox.editLesson(Number(id), { hoi, tra, trang });
    const ds = await inbox.listLessons("duyet");
    if (ds.length) await knowledgeBase.save("hoi-dap-da-hoc.txt", ds.map((h) => `Hỏi: ${h.hoi}\nĐáp: ${h.tra}`).join("\n\n"));
    else await knowledgeBase.remove("hoi-dap-da-hoc.txt");
    return ctx.json(200, {});
  });
}
