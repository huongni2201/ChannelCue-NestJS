// Đăng bài đã duyệt ở trang "Lịch đăng bài" lên Fanpage / kênh Telegram / web WordPress đúng giờ hẹn.
// Bài nằm trong taiLieu (thư mục "Lịch đăng bài"), noiDung là JSON. Chỉ đăng bài tt="duyet" và luc đã tới.
const VH = "revidapi-vanhanh", FOLDER = "Lịch đăng bài", GRAPH = "https://graph.facebook.com/v21.0/";

const TONE_GUIDE = { facebook: "Fanpage: 60-120 chữ, thân thiện, câu đầu gây chú ý, kết bằng câu hỏi, 3 hashtag.", instagram: "Instagram: 40-90 chữ, xuống dòng thoáng, 5-8 hashtag cuối bài.",
  threads: "Threads: dưới 450 ký tự, như trò chuyện, tối đa 1 hashtag.", telegram: "Telegram: 40-80 chữ, gạch đầu dòng, không hashtag.", wordpress: "Blog SEO 400-700 chữ, dòng đầu là tiêu đề.",
  fbcn: "Facebook cá nhân: 40-100 chữ, giọng người thật kể chuyện, không văn quảng cáo, tối đa 2 hashtag.", tiktok: "TikTok: chú thích dưới 150 chữ, câu đầu móc tò mò, 3-5 hashtag xu hướng.",
  youtube: "YouTube: dòng đầu là tiêu đề dưới 90 ký tự có từ khoá, sau đó mô tả 80-150 chữ, 3 hashtag cuối." };

export function schedulePosts({ erp, getConfig, patchConfig, reportError, listChannels, browserPool }) {
  let isTicking = false, lastRenewAt = 0, lastPlanAt = 0, isPlanning = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function postForm(url, form) {
    const r = await fetch(url, { method: "POST", body: new URLSearchParams(form), signal: AbortSignal.timeout(60e3) });
    return r.json().catch(() => ({ error: { message: "HTTP " + r.status } }));
  }
  // Instagram/Threads: tạo container rồi publish; container ảnh có khi chưa sẵn, thử lại vài lần.
  async function publishTwoStep(createStep, publishUrl, token) {
    try {
      const container = await postForm(createStep.url, { ...createStep.form, access_token: token });
      if (!container.id) return { loi: container.error?.message || "Không tạo được bài" };
      for (let i = 0; i < 6; i++) {
        await sleep(i ? 5e3 : 2e3);
        const published = await postForm(publishUrl, { creation_id: container.id, access_token: token });
        if (published.id) return { id: published.id };
        if (i === 5 || !/not ready|9007|chưa sẵn/i.test(JSON.stringify(published.error || {}))) return { loi: published.error?.message || "Không xuất bản được" };
      }
    } catch (e) { return { loi: e.message }; }
  }
  const postInstagram = (t, b) => !b.anh ? Promise.resolve({ loi: "Instagram bắt buộc có ảnh — dán link ảnh cho bài này" })
    : publishTwoStep({ url: GRAPH + t.ig + "/media", form: { image_url: b.anh, caption: b.noiDung.slice(0, 2200) } }, GRAPH + t.ig + "/media_publish", t.token);
  const THREADS = "https://graph.threads.net/v1.0/";
  const postThreads = (k, b) => publishTwoStep({ url: THREADS + "me/threads", form: b.anh ? { media_type: "IMAGE", image_url: b.anh, text: b.noiDung.slice(0, 500) } : { media_type: "TEXT", text: b.noiDung.slice(0, 500) } },
    THREADS + "me/threads_publish", k.token);
  // Token Threads dài hạn sống 60 ngày: còn dưới 20 ngày thì tự gia hạn, mỗi 6 giờ xem một lần.
  async function renewThreadsTokens() {
    if (Date.now() - lastRenewAt < 6 * 3600e3) return;
    lastRenewAt = Date.now();
    const posting = getConfig().dangBai || {}, accounts = posting.threads || [];
    let changed = false;
    const renewed = await Promise.all(accounts.map(async (k) => {
      if ((k.het || 0) - Date.now() > 20 * 864e5) return k;
      const d = await fetch(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(k.token)}`, { signal: AbortSignal.timeout(20e3) }).then((x) => x.json()).catch((e) => ({ error: { message: e.message } }));
      if (!d.access_token) { reportError?.("dang-bai", `Gia hạn token Threads ${k.ten} lỗi: ${d.error?.message || "?"}`); return k; }
      changed = true; return { ...k, token: d.access_token, het: Date.now() + (d.expires_in || 5184000) * 1e3 };
    }));
    if (changed) patchConfig?.({ dangBai: { ...posting, threads: renewed } });
  }
  async function postFacebook(page, b) {
    const form = new URLSearchParams({ access_token: page.token });
    if (b.anh) { form.set("url", b.anh); form.set("caption", b.noiDung); } else form.set("message", b.noiDung);
    try {
      const r = await fetch(GRAPH + page.id + (b.anh ? "/photos" : "/feed"), { method: "POST", body: form, signal: AbortSignal.timeout(60e3) });
      const d = await r.json().catch(() => ({}));
      return d.id ? { id: d.post_id || d.id } : { loi: d.error?.message || "HTTP " + r.status };
    } catch (e) { return { loi: e.message }; }
  }
  async function postTelegram(k, b) {
    const text = b.noiDung.slice(0, b.anh ? 1024 : 4096);
    try {
      const r = await fetch(`https://api.telegram.org/bot${k.token}/${b.anh ? "sendPhoto" : "sendMessage"}`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(b.anh ? { chat_id: k.chat, photo: b.anh, caption: text } : { chat_id: k.chat, text: text }), signal: AbortSignal.timeout(60e3) });
      const d = await r.json().catch(() => ({}));
      return d.ok ? { id: String(d.result.message_id) } : { loi: d.description || "HTTP " + r.status };
    } catch (e) { return { loi: e.message }; }
  }
  async function postWordpress(k, b) {
    const [head, ...body] = b.noiDung.trim().split("\n");
    const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const html = (b.anh ? `<p><img src="${esc(b.anh)}" alt="" /></p>` : "") + body.join("\n").split(/\n{2,}/).filter((x) => x.trim()).map((x) => `<p>${esc(x).replace(/\n/g, "<br/>")}</p>`).join("");
    try {
      const r = await fetch(k.url + "/wp-json/wp/v2/posts", { method: "POST", signal: AbortSignal.timeout(60e3),
        headers: { "content-type": "application/json", Authorization: "Basic " + Buffer.from(k.user + ":" + k.mk).toString("base64") },
        body: JSON.stringify({ title: head.slice(0, 200), content: html || esc(head), status: "publish" }) });
      const d = await r.json().catch(() => ({}));
      return d.id ? { id: String(d.id), link: d.link } : { loi: d.message || "HTTP " + r.status };
    } catch (e) { return { loi: e.message }; }
  }
  function findChannel(channelId) {
    const c = getConfig(), [kind, id] = channelId.split(/:(.*)/s);
    if (kind === "fb") { const t = (c.facebook?.pages || []).find((x) => x.id === id); return t && { name: t.name || id, publish: (b) => postFacebook(t, b) }; }
    if (kind === "tg") { const t = (c.dangBai?.telegram || []).find((x) => x.id === id); return t && { name: t.ten, publish: (b) => postTelegram(t, b) }; }
    if (kind === "ig") { const t = (c.facebook?.pages || []).find((x) => x.ig === id); return t && { name: "Instagram " + (t.igTen || id), publish: (b) => postInstagram(t, b) }; }
    if (kind === "th") { const t = (c.dangBai?.threads || []).find((x) => x.id === id); return t && { name: "Threads " + t.ten, publish: (b) => postThreads(t, b) }; }
    if (kind === "td") { const t = (c.dangBai?.trinhDuyet || []).find((x) => x.id === id); return t && browserPool && { name: t.ten, publish: (b) => browserPool.publish(t, b) }; }
    if (kind === "wp") { const t = (c.dangBai?.wordpress || []).find((x) => x.id === id); return t && { name: t.ten, publish: (b) => postWordpress(t, b) }; }
  }
  async function tick() {
    if (isTicking) return;
    isTicking = true;
    try {
      await renewThreadsTokens().catch((e) => reportError?.("dang-bai", e.message));
      const pages = getConfig().facebook?.pages || [];
      const due = (await erp.readAll(VH, "taiLieu")).filter((t) => t.thuMuc === FOLDER).flatMap((t) => {
        try { const b = JSON.parse(t.noiDung); return b.tt === "duyet" && b.luc <= Date.now() ? [{ t, b }] : []; } catch { return []; }
      });
      if (!due.length) return;
      for (const { t, b } of due) {
        // Kênh khách tick trong bảng; bài cũ chưa chọn kênh thì đăng Trang đầu tiên.
        const chosen = b.kenh?.length ? b.kenh : pages[0] ? ["fb:" + pages[0].id] : [];
        if (!chosen.length) continue;   // chưa chọn kênh nào: giữ nguyên chờ, không báo lỗi
        const results = { ...(b.ketQua || {}) };
        for (const channelId of chosen) {
          if (results[channelId]?.id) continue;   // đã lên Trang này rồi, thử lại chỉ đăng chỗ lỗi
          const target = findChannel(channelId);
          results[channelId] = target ? await target.publish({ ...b, noiDung: b.banRieng?.[channelId]?.trim() || b.noiDung }) : { loi: "Kênh chưa nối hoặc đã gỡ" };
        }
        const error = Object.entries(results).filter(([, v]) => v.loi).map(([k, v]) => `${findChannel(k)?.name || k}: ${v.loi}`).join("; ");
        const result = { ...b, ketQua: results, tt: error ? "loi" : "da-dang", loi: error, fbId: Object.values(results).find((v) => v.id)?.id || "" };
        await erp.writeMany([{ db: VH, kho: "taiLieu", id: t.id, v: { ...t, noiDung: JSON.stringify(result), sua: Date.now() } }], "dang-bai");
        reportError?.("dang-bai", `${error ? "Lỗi đăng" : "Đã đăng"} "${t.ten}" lên ${chosen.length} kênh${error ? ": " + error : ""}`);
      }
    } finally { isTicking = false; }
  }
  // AI tự lên lịch (bật ở trang Lịch đăng bài, giống bot tự trả lời): ngày nào trong N ngày tới còn thiếu bài thì AI viết bù,
  // nguồn là hàng hoá + tài liệu Thị trường mới nhất + chủ đề chủ đặt; tránh lặp ý các bài gần đây. Không tự duyệt thì giao việc "Duyệt bài" cho chủ.
  async function planSchedule(force = false) {
    const config = getConfig(), cf = config.lichTuDong || {};   // cf = cấu hình "AI tự lên lịch"
    if ((!cf.bat && !force) || isPlanning || (!force && Date.now() - lastPlanAt < 6 * 3600e3)) return 0;
    if (!config.apiKey) throw new Error("Chưa nhập khoá API RevidAPI trong Kênh Chat.");
    isPlanning = true; lastPlanAt = Date.now();
    try {
      const docs = await erp.readAll(VH, "taiLieu"), posts = docs.filter((t) => t.thuMuc === FOLDER).flatMap((t) => { try { return [JSON.parse(t.noiDung)]; } catch { return []; } });
      const dayCount = Math.min(30, Math.max(1, +cf.soNgay || 7)), everyDay = Math.min(3, Math.max(1, +cf.moiNgay || 1));
      const [hh, mm] = String(cf.gio || "19:00").split(":").map(Number), today = new Date(); today.setHours(0, 0, 0, 0);
      const emptySlots = [];
      for (let i = 1; i <= dayCount; i++) {
        const d = new Date(today.getTime() + i * 864e5), existingCount = posts.filter((b) => new Date(b.luc).toDateString() === d.toDateString()).length;
        for (let j = existingCount; j < everyDay; j++) emptySlots.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh || 19, mm || 0).getTime() + j * 3 * 3600e3);
      }
      if (!emptySlots.length) return 0;
      const targetChannels = (listChannels?.() || []).filter((k) => !cf.kenh?.length || cf.kenh.includes(k.ma));
      if (!targetChannels.length) throw new Error("Chưa có kênh đăng nào để AI lên lịch.");
      const productLines = (await erp.readAll("revidapi-erp", "sanPham")).filter((x) => x.giaBan).slice(0, 30).map((x) => `${x.ten} – ${x.giaBan}đ`).join("\n");
      const marketDoc = docs.filter((t) => t.thuMuc === "Thị trường").sort((a, b) => b.sua - a.sua)[0];
      const recentIdeas = posts.sort((a, b) => b.luc - a.luc).slice(0, 12).map((b) => "- " + String(b.yTuong || b.noiDung).split("\n")[0].slice(0, 80)).join("\n");
      const r = await fetch(config.apiBaseUrl + "/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(300e3),
        headers: { "content-type": "application/json", authorization: "Bearer " + config.apiKey },
        body: JSON.stringify({ model: cf.model || config.model, response_format: { type: "json_object" }, messages: [
          { role: "system", content: `Bạn là người lên lịch nội dung cho cửa hàng nhỏ. Viết ${emptySlots.length} bài khác chủ đề nhau (sản phẩm, mẹo, câu chuyện cửa hàng, cảm ơn khách, dịp lễ trong tuần). Chỉ dùng sản phẩm và giá có trong danh sách, không bịa ưu đãi.
Mỗi bài viết riêng một bản cho từng kênh theo giọng của kênh đó. Trả DUY NHẤT JSON {"bai":[{"yTuong":"...","moTaAnh":"một câu tiếng Anh mô tả ảnh, không chữ trong ảnh","ban":{"<mã kênh>":"bài viết"}}]}` },
          { role: "user", content: `Kênh:\n${targetChannels.map((k) => `${k.ma} (${k.loai}): ${k.prompt || TONE_GUIDE[k.loai] || ""}`).join("\n")}\n\nChủ đề chủ đặt: ${cf.chuDe || "tuỳ bạn"}\n\nSản phẩm:\n${productLines || "(chưa có)"}\n\n${marketDoc ? "Thị trường gần nhất:\n" + marketDoc.noiDung.slice(0, 1500) + "\n\n" : ""}Bài gần đây (đừng lặp ý):\n${recentIdeas || "(chưa có)"}` }] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || j.detail || "HTTP " + r.status);
      const text = j.choices?.[0]?.message?.content || "", generated = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).bai || [];
      const records = [], createdAt = Date.now();
      generated.slice(0, emptySlots.length).forEach((x, i) => {
        const perChannel = Object.fromEntries(Object.entries(x.ban || {}).filter(([channelId, v]) => targetChannels.some((k) => k.ma === channelId) && String(v).trim()).map(([channelId, v]) => [channelId, String(v).trim()]));
        const channelIds = Object.keys(perChannel); if (!channelIds.length) return;
        const content = perChannel[channelIds[0]], id = `ai-bai-${createdAt.toString(36)}-${i}`;
        records.push({ db: VH, kho: "taiLieu", id, v: { id, thuMuc: FOLDER, ten: content.split("\n")[0].slice(0, 60), sua: createdAt, noiDung: JSON.stringify({
          luc: emptySlots[i], yTuong: String(x.yTuong || ""), noiDung: content, banRieng: Object.fromEntries(channelIds.slice(1).map((m) => [m, perChannel[m]])), moTaAnh: String(x.moTaAnh || ""),
          kenh: channelIds, tt: cf.tuDuyet ? "duyet" : "nhap", ai: true, tao: createdAt }) } });
      });
      if (records.length && !cf.tuDuyet) {
        const id = `ai-viec-lich-${createdAt.toString(36)}`, d = (t) => new Date(t).toLocaleDateString("vi-VN");
        records.push({ db: VH, kho: "congViec", id, v: { id, ten: `Duyệt ${records.length} bài AI lên lịch (${d(emptySlots[0])}–${d(emptySlots[records.length - 1])})`, moTa: "Mở Lịch đăng bài, xem lại nội dung và ảnh, bấm Duyệt. Bài chưa duyệt sẽ không đăng.",
          nguoiId: "", uuTien: "vua", han: new Date(emptySlots[0] - 864e5 / 2).toISOString().slice(0, 10), tt: "can-lam", tao: createdAt } });
      }
      if (records.length) await erp.writeMany(records, "lich-tu-dong");
      const count = records.filter((x) => x.kho === "taiLieu").length;
      reportError?.("dang-bai", `AI lên lịch ${count} bài${cf.tuDuyet ? " (tự duyệt)" : ", chờ chủ duyệt"}`);
      return count;
    } finally { isPlanning = false; }
  }
  tick().catch(e => reportError?.("dang-bai", e.message));
  setInterval(() => planSchedule().catch((e) => reportError?.("dang-bai", "AI lên lịch lỗi: " + e.message)), 3600e3).unref();
  setTimeout(() => planSchedule().catch(() => {}), 30e3).unref();
  schedulePosts.lapNgay = () => planSchedule(true);
  return setInterval(() => tick().catch((e) => reportError?.("dang-bai", e.message)), 60e3).unref();
}
