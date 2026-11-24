import crypto from "node:crypto";
import { schedulePosts } from "../../domain/post-scheduler.mjs";
import { BROWSER_KINDS } from "../../lib/browser.mjs";
import { keepIfMasked } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerSettingsRoutes(router: Router, svc: Pick<AppServices, "config" | "patchConfig" | "inbox" | "zaloOA" | "facebookPage" | "browserPool" | "listPostChannels">) {
  const { config, patchConfig, inbox, zaloOA, facebookPage, browserPool, listPostChannels } = svc;
  router.add("POST", "/api/kenh-dang", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const s = (v, n = 300) => String(v || "").trim().slice(0, n);
    const db = { prompt: config.get().dangBai?.prompt || {}, telegram: [...(config.get().dangBai?.telegram || [])], wordpress: [...(config.get().dangBai?.wordpress || [])], threads: [...(config.get().dangBai?.threads || [])], trinhDuyet: [...(config.get().dangBai?.trinhDuyet || [])] };
    const lay = (u) => fetch(u, { signal: AbortSignal.timeout(20e3) }).then((x) => x.json()).catch((e) => ({ error: { message: e.message } }));
    if (m.lichTuDong) {   // chế độ AI tự lên lịch: bật/tắt, số ngày, bài/ngày, giờ, kênh, tự duyệt
      const l = m.lichTuDong;
      patchConfig({ lichTuDong: { bat: !!l.bat, tuDuyet: !!l.tuDuyet, soNgay: +l.soNgay || 7, moiNgay: +l.moiNgay || 1, gio: s(l.gio, 5) || "19:00", chuDe: s(l.chuDe, 500), model: s(l.model, 100), kenh: Array.isArray(l.kenh) ? l.kenh.map(String) : [] } });
      if (!l.chayNgay) return ctx.json(200, { kenhDang: listPostChannels() });
      try { return ctx.json(200, { kenhDang: listPostChannels(), so: await schedulePosts.lapNgay() }); } catch (e) { return ctx.json(400, { loi: e.message }); }
    }
    if (m.prompt !== undefined && m.ma) {   // system prompt AI riêng cho kênh — không phải bí mật nên trả ra được
      patchConfig({ dangBai: { ...db, prompt: { ...(config.get().dangBai?.prompt || {}), [String(m.ma)]: String(m.prompt).slice(0, 4000) } } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.xoa) {
      const [kind, id] = String(m.xoa).split(/:(.*)/s);
      if (kind === "fb") patchConfig({ facebook: { ...config.get().facebook, trang: config.get().facebook.trang.filter((t) => t.id !== id) } });
      else if (kind === "ig") patchConfig({ facebook: { ...config.get().facebook, trang: config.get().facebook.trang.map((t) => t.ig === id ? { ...t, ig: undefined, igTen: undefined } : t) } });
      else patchConfig({ dangBai: { ...db, telegram: db.telegram.filter((t) => t.id !== id), wordpress: db.wordpress.filter((t) => t.id !== id), threads: db.threads.filter((t) => t.id !== id), trinhDuyet: db.trinhDuyet.filter((t) => t.id !== id) } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.dangNhap) {   // mở lại cửa sổ đăng nhập cho kênh trình duyệt
      const t = db.trinhDuyet.find((x) => "td:" + x.id === m.dangNhap);
      if (!t) return ctx.json(404, { loi: "Không thấy kênh." });
      try { await browserPool.dangNhap(t.id, t.loai); } catch (e) { return ctx.json(400, { loi: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (BROWSER_KINDS[m.loai]) {
      const t = { id: m.loai + "-" + Date.now().toString(36), loai: m.loai, ten: s(m.ten, 80) || BROWSER_KINDS[m.loai].ten, dn: false };
      try { await browserPool.dangNhap(t.id, t.loai); } catch (e) { return ctx.json(400, { loi: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      patchConfig({ dangBai: { ...db, trinhDuyet: [...db.trinhDuyet, t] } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.loai === "facebook" && m.appSecret) {
      // App ID + App Secret + token người dùng ngắn hạn -> token dài hạn -> token Trang không hết hạn (kèm Instagram nối với Trang).
      const appId = s(m.appId, 40), sec = s(m.appSecret, 100), ut = s(m.token, 800), G = "https://graph.facebook.com/v21.0/";
      if (!/^\d{5,}$/.test(appId) || !sec || !ut) return ctx.json(400, { loi: "Cần App ID, App Secret và User Access Token." });
      const dai = await lay(`${G}oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${encodeURIComponent(sec)}&fb_exchange_token=${encodeURIComponent(ut)}`);
      if (!dai.access_token) return ctx.json(400, { loi: "Facebook không đổi được token: " + (dai.error?.message || "không rõ") });
      const ac = await lay(`${G}me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(dai.access_token)}`);
      if (ac.error) return ctx.json(400, { loi: "Facebook từ chối: " + ac.error.message });
      if (!ac.data?.length) return ctx.json(400, { loi: "Tài khoản này không quản lý Trang nào, hoặc token thiếu quyền pages_show_list / pages_manage_posts." });
      const cu = config.get().facebook?.trang || [], moi = ac.data.map((p) => ({ ...cu.find((x) => x.id === p.id), id: p.id, ten: p.name, token: p.access_token, ig: p.instagram_business_account?.id, igTen: p.instagram_business_account?.username }));
      patchConfig({ facebook: { ...config.get().facebook, appId, appSecret: keepIfMasked(sec, config.get().facebook?.appSecret), trang: [...cu.filter((x) => !moi.some((y) => y.id === x.id)), ...moi] } });
    } else if (m.loai === "threads") {
      const sec = s(m.appSecret, 100), ut = s(m.token, 800);
      if (!ut) return ctx.json(400, { loi: "Cần Threads Access Token." });
      let tk = ut, het = Date.now() + 3600e3;
      if (sec) {
        const d = await lay(`https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(sec)}&access_token=${encodeURIComponent(ut)}`);
        if (d.access_token) { tk = d.access_token; het = Date.now() + (d.expires_in || 5184000) * 1e3; }
        else if (!/long/i.test(d.error?.message || "")) return ctx.json(400, { loi: "Threads không đổi được token: " + (d.error?.message || "không rõ") });
      }
      const me = await lay(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(tk)}`);
      if (!me.id) return ctx.json(400, { loi: "Threads từ chối token: " + (me.error?.message || "không rõ") });
      if (tk === ut && !sec) het = Date.now() + 50 * 864e5;   // khách dán sẵn token dài hạn
      db.threads = [...db.threads.filter((x) => x.id !== me.id), { id: me.id, ten: me.username, token: tk, het }];
      patchConfig({ dangBai: db });
    } else if (m.loai === "facebook") {
      const t = { id: s(m.id, 40), ten: s(m.ten, 80), token: s(m.token, 600) };
      if (!/^\d{5,}$/.test(t.id) || !t.token) return ctx.json(400, { loi: "Cần ID Trang (dãy số) và Page Access Token." });
      // Chỉ kiểm token đúng Trang; đăng bài không cần quyền nhắn tin như kiemTrang đòi.
      const me = await fetch(`https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(t.token)}`, { signal: AbortSignal.timeout(15e3) }).then((x) => x.json()).catch((e) => ({ error: e }));
      if (me.error) return ctx.json(400, { loi: "Facebook từ chối token: " + me.error.message });
      if (String(me.id) !== t.id) return ctx.json(400, { loi: `Token này của "${me.name}" (ID ${me.id}), không phải Trang ${t.id}. Cần Page Access Token.` });
      t.ten ||= me.name;
      patchConfig({ facebook: { ...config.get().facebook, trang: [...config.get().facebook.trang.filter((x) => x.id !== t.id), t] } });
    } else if (m.loai === "telegram") {
      const token = s(m.token, 100) || config.get().telegram?.token || "", chat = s(m.chat, 100);
      if (!token || !chat) return ctx.json(400, { loi: "Cần Bot token và @kênh hoặc chat_id." });
      const r = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(chat)}`, { signal: AbortSignal.timeout(15e3) }).then((x) => x.json()).catch((e) => ({ description: e.message }));
      if (!r.ok) return ctx.json(400, { loi: "Telegram từ chối: " + (r.description || "không rõ") + ". Bot phải là admin của kênh." });
      db.telegram = [...db.telegram.filter((x) => x.chat !== chat), { id: String(r.result.id), ten: s(m.ten, 80) || r.result.title || chat, token, chat }];
      patchConfig({ dangBai: db });
    } else if (m.loai === "wordpress") {
      const url = s(m.url, 200).replace(/\/+$/, ""), user = s(m.user, 80), mk = s(m.mk, 100);
      if (!/^https?:\/\//.test(url) || !user || !mk) return ctx.json(400, { loi: "Cần địa chỉ web, tên đăng nhập và Application Password." });
      const r = await fetch(url + "/wp-json/wp/v2/users/me?context=edit", { headers: { Authorization: "Basic " + Buffer.from(user + ":" + mk.replace(/\s+/g, "")).toString("base64") }, signal: AbortSignal.timeout(20e3) })
        .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch((e) => ({ j: { message: e.message } }));
      if (!r.ok) return ctx.json(400, { loi: "WordPress từ chối: " + (r.j.message || "sai tài khoản") });
      const id = new URL(url).host;
      db.wordpress = [...db.wordpress.filter((x) => x.id !== id), { id, ten: s(m.ten, 80) || id, url, user, mk: mk.replace(/\s+/g, "") }];
      patchConfig({ dangBai: db });
    } else return ctx.json(400, { loi: "Loại kênh không hỗ trợ." });
    return ctx.json(200, { kenhDang: listPostChannels() });
  });
  router.add("POST", "/api/cau-hinh", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody(2e5)).toString() || "{}");
    const oaCu = { ...config.get().zaloOA };
    patchConfig({
      bat: !!m.bat, model: String(m.model || config.get().model), modelDuPhong: String(m.modelDuPhong ?? config.get().modelDuPhong ?? ""), hanGiay: Math.min(90, Math.max(8, Number(m.hanGiay) || 12)), toiDaRa: Math.min(2000, Math.max(300, Number(m.toiDaRa) || 800)),
      vaiTro: String(m.vaiTro || "").slice(0, 3000), gio: String(m.gio || ""), ngoaiGio: String(m.ngoaiGio || "").slice(0, 500),
      khiLoi: String(m.khiLoi || "").slice(0, 500), khoa: keepIfMasked(m.khoa, config.get().khoa) || config.get().khoa,
      chuyenChu: !!m.chuyenChu, cauCho: String(m.cauCho ?? config.get().cauCho ?? "").slice(0, 500),
      ...(m.boNoiChu ? { baoChu: null } : {}),
      hoiNhanh: (m.hoiNhanh || []).slice(0, 100).map((h) => ({ khi: String(h.khi || ""), tra: String(h.tra || "").slice(0, 2000) })),
      boQua: (m.boQua || []).map(String).slice(0, 500),
      zalo: { traLoiNhom: !!m.zalo?.traLoiNhom, tenGoi: String(m.zalo?.tenGoi || "") },
      telegram: { traLoiNhom: !!m.telegram?.traLoiNhom, tenGoi: String(m.telegram?.tenGoi || ""), token: keepIfMasked(m.telegram?.token, config.get().telegram.token) || "" },
      web: { ten: String(m.web?.ten ?? config.get().web?.ten ?? "").slice(0, 60), mau: /^#[0-9a-f]{6}$/i.test(m.web?.mau || "") ? m.web.mau : (config.get().web?.mau || "#2f9e44"), chao: String(m.web?.chao ?? config.get().web?.chao ?? "").slice(0, 300) },
      zaloOA: { ...config.get().zaloOA, appId: String(m.zaloOA?.appId || ""), secretKey: keepIfMasked(m.zaloOA?.secretKey, config.get().zaloOA.secretKey) || "",
                oaSecretKey: keepIfMasked(m.zaloOA?.oaSecretKey, config.get().zaloOA.oaSecretKey) || "",
                refreshToken: keepIfMasked(m.zaloOA?.refreshToken, config.get().zaloOA.refreshToken) || "",
                accessToken: keepIfMasked(m.zaloOA?.accessToken, config.get().zaloOA.accessToken) || "",
                xacThucTen: String(m.zaloOA?.xacThucTen ?? config.get().zaloOA.xacThucTen ?? "").trim().slice(0, 100),
                xacThucNoiDung: String(m.zaloOA?.xacThucNoiDung ?? config.get().zaloOA.xacThucNoiDung ?? "").trim().slice(0, 4000) },
      // Giữ appId và Instagram đã nối ở Lịch đăng bài — form quản trị không biết các trường đó.
      facebook: { maXacMinh: config.get().facebook.maXacMinh, appId: config.get().facebook.appId, appSecret: keepIfMasked(m.facebook?.appSecret, config.get().facebook.appSecret) || "",
                  trang: (m.facebook?.trang || []).map((t) => { const cu = config.get().facebook.trang.find((c) => c.id === String(t.id || "").trim()) || {};
                    return { ...cu, id: String(t.id || "").trim(), ten: String(t.ten || ""), token: keepIfMasked(t.token, cu.token) || "" }; }).filter((t) => t.id) },
    });
    // Đổi App ID / Secret key / Refresh token thì lấy token mới ngay, báo lỗi lên panel luôn
    // (trước đây giữ access token cũ, lỗi chỉ lộ ra khi khách nhắn mà bot im).
    const doiOA = ["appId", "secretKey", "refreshToken"].some((k) => (config.get().zaloOA[k] || "") !== (oaCu[k] || ""));
    if (config.get().zaloOA.refreshToken && (doiOA || !config.get().zaloOA.accessToken)) {
      if (doiOA) patchConfig({ zaloOA: { ...config.get().zaloOA, accessToken: "" } });
      await zaloOA.refreshToken().catch((e) => { zaloOA.loiToken = "Không gọi được Zalo: " + e.message; });
      if (zaloOA.loiToken) return ctx.json(200, { canhBao: "Zalo OA: " + zaloOA.loiToken });
    }
    const fbMoi = config.get().facebook.trang.filter((t) => t.token);
    const loiFB = (await Promise.all(fbMoi.map((t) => facebookPage.findPage(t)))).filter(Boolean);
    if (loiFB.length) return ctx.json(200, { canhBao: "Fanpage: " + loiFB.join(" · ") });
    return ctx.json(200, {});
  });
  router.add("POST", "/api/the-mau", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody(1e5)).toString() || "{}");
    const the = (m.the || []).slice(0, 30).map((t, i) => ({
      id: /^t[\w]{1,12}$/.test(t.id) ? t.id : "t" + crypto.randomBytes(3).toString("hex"),
      ten: String(t.ten || "").trim().slice(0, 30), mau: /^#[0-9a-f]{6}$/i.test(t.mau) ? t.mau : "#868e96",
      tu: String(t.tu || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20).join(", ").slice(0, 300) })).filter((t) => t.ten);
    const mau = (m.mau || []).slice(0, 100).map((x) => ({ tat: String(x.tat || "").trim().replace(/\s+/g, "-").slice(0, 20), chu: String(x.chu || "").trim().slice(0, 2000) }))
      .filter((x) => x.tat && x.chu);
    for (const cu of config.get().the) if (!the.some((t) => t.id === cu.id)) await inbox.removeTag(cu.id);   // thẻ bị xoá → gỡ khỏi các cuộc
    patchConfig({ the, mau });
    return ctx.json(200, { the, mau });
  });
}
