import { schedulePosts } from "../../domain/post-scheduler.mjs";
import { BROWSER_KINDS } from "../../lib/browser.mjs";
import { keepIfMasked } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

const GRAPH = "https://graph.facebook.com/v21.0/";
const clip = (value, max = 300) => String(value || "").trim().slice(0, max);
const fetchJson = (url) => fetch(url, { signal: AbortSignal.timeout(20e3) }).then((x) => x.json()).catch((e) => ({ error: { message: e.message } }));

/** Kênh đăng bài: Facebook, Threads, Telegram, WordPress và các kênh đăng qua trình duyệt. Dữ liệu nằm ở `dangBai` / `facebook` trong cấu hình. */
export function registerPostChannelRoutes(router: Router, svc: Pick<AppServices, "config" | "patchConfig" | "browserPool" | "listPostChannels">) {
  const { config, patchConfig, browserPool, listPostChannels } = svc;

  // Mỗi hàm kết nối trả chuỗi lỗi (route trả 400) hoặc null khi đã lưu vào cấu hình.

  // App ID + App Secret + token người dùng ngắn hạn -> token dài hạn -> token Trang không hết hạn (kèm Instagram nối với Trang).
  async function connectFacebookApp(m) {
    const appId = clip(m.appId, 40), secret = clip(m.appSecret, 100), userToken = clip(m.token, 800);
    if (!/^\d{5,}$/.test(appId) || !secret || !userToken) return "Cần App ID, App Secret và User Access Token.";
    const longLived = await fetchJson(`${GRAPH}oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${encodeURIComponent(secret)}&fb_exchange_token=${encodeURIComponent(userToken)}`);
    if (!longLived.access_token) return "Facebook không đổi được token: " + (longLived.error?.message || "không rõ");
    const accounts = await fetchJson(`${GRAPH}me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(longLived.access_token)}`);
    if (accounts.error) return "Facebook từ chối: " + accounts.error.message;
    if (!accounts.data?.length) return "Tài khoản này không quản lý Trang nào, hoặc token thiếu quyền pages_show_list / pages_manage_posts.";
    const existing = config.get().facebook?.pages || [], fetched = accounts.data.map((p) => ({ ...existing.find((x) => x.id === p.id), id: p.id, name: p.name, token: p.access_token, ig: p.instagram_business_account?.id, igTen: p.instagram_business_account?.username }));
    patchConfig({ facebook: { ...config.get().facebook, appId, appSecret: keepIfMasked(secret, config.get().facebook?.appSecret), pages: [...existing.filter((x) => !fetched.some((y) => y.id === x.id)), ...fetched] } });
    return null;
  }

  async function connectThreads(m, posting) {
    const secret = clip(m.appSecret, 100), userToken = clip(m.token, 800);
    if (!userToken) return "Cần Threads Access Token.";
    let token = userToken, expiresAt = Date.now() + 3600e3;
    if (secret) {
      const exchanged = await fetchJson(`https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(secret)}&access_token=${encodeURIComponent(userToken)}`);
      if (exchanged.access_token) { token = exchanged.access_token; expiresAt = Date.now() + (exchanged.expires_in || 5184000) * 1e3; }
      else if (!/long/i.test(exchanged.error?.message || "")) return "Threads không đổi được token: " + (exchanged.error?.message || "không rõ");
    }
    const me = await fetchJson(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(token)}`);
    if (!me.id) return "Threads từ chối token: " + (me.error?.message || "không rõ");
    if (token === userToken && !secret) expiresAt = Date.now() + 50 * 864e5;   // khách dán sẵn token dài hạn
    posting.threads = [...posting.threads.filter((x) => x.id !== me.id), { id: me.id, ten: me.username, token, het: expiresAt }];
    patchConfig({ dangBai: posting });
    return null;
  }

  async function connectFacebookPage(m) {
    const page = { id: clip(m.id, 40), name: clip(m.ten, 80), token: clip(m.token, 600) };
    if (!/^\d{5,}$/.test(page.id) || !page.token) return "Cần ID Trang (dãy số) và Page Access Token.";
    // Chỉ kiểm token đúng Trang; đăng bài không cần quyền nhắn tin như findPage đòi.
    const me = await fetch(`${GRAPH}me?fields=id,name&access_token=${encodeURIComponent(page.token)}`, { signal: AbortSignal.timeout(15e3) }).then((x) => x.json()).catch((e) => ({ error: e }));
    if (me.error) return "Facebook từ chối token: " + me.error.message;
    if (String(me.id) !== page.id) return `Token này của "${me.name}" (ID ${me.id}), không phải Trang ${page.id}. Cần Page Access Token.`;
    page.name ||= me.name;
    patchConfig({ facebook: { ...config.get().facebook, pages: [...config.get().facebook.pages.filter((x) => x.id !== page.id), page] } });
    return null;
  }

  async function connectTelegram(m, posting) {
    const token = clip(m.token, 100) || config.get().telegram?.token || "", chat = clip(m.chat, 100);
    if (!token || !chat) return "Cần Bot token và @kênh hoặc chat_id.";
    const r = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(chat)}`, { signal: AbortSignal.timeout(15e3) }).then((x) => x.json()).catch((e) => ({ description: e.message }));
    if (!r.ok) return "Telegram từ chối: " + (r.description || "không rõ") + ". Bot phải là admin của kênh.";
    posting.telegram = [...posting.telegram.filter((x) => x.chat !== chat), { id: String(r.result.id), ten: clip(m.ten, 80) || r.result.title || chat, token, chat }];
    patchConfig({ dangBai: posting });
    return null;
  }

  async function connectWordpress(m, posting) {
    const url = clip(m.url, 200).replace(/\/+$/, ""), user = clip(m.user, 80), appPassword = clip(m.mk, 100);
    if (!/^https?:\/\//.test(url) || !user || !appPassword) return "Cần địa chỉ web, tên đăng nhập và Application Password.";
    const r = await fetch(url + "/wp-json/wp/v2/users/me?context=edit", { headers: { Authorization: "Basic " + Buffer.from(user + ":" + appPassword.replace(/\s+/g, "")).toString("base64") }, signal: AbortSignal.timeout(20e3) })
      .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch((e) => ({ j: { message: e.message } }));
    if (!r.ok) return "WordPress từ chối: " + (r.j.message || "sai tài khoản");
    const id = new URL(url).host;
    posting.wordpress = [...posting.wordpress.filter((x) => x.id !== id), { id, ten: clip(m.ten, 80) || id, url, user, mk: appPassword.replace(/\s+/g, "") }];
    patchConfig({ dangBai: posting });
    return null;
  }

  // loai → hàm kết nối. Facebook có hai cách: App ID/Secret (đổi token dài hạn) hoặc dán Page Access Token.
  const CONNECTORS = {
    facebook: (m, posting) => m.appSecret ? connectFacebookApp(m) : connectFacebookPage(m),
    threads: connectThreads,
    telegram: connectTelegram,
    wordpress: connectWordpress,
  };

  router.add("POST", "/api/kenh-dang", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const postConfig = config.get().dangBai;
    const posting = { prompt: postConfig?.prompt || {}, telegram: [...(postConfig?.telegram || [])], wordpress: [...(postConfig?.wordpress || [])], threads: [...(postConfig?.threads || [])], trinhDuyet: [...(postConfig?.trinhDuyet || [])] };
    if (m.lichTuDong) {   // chế độ AI tự lên lịch: bật/tắt, số ngày, bài/ngày, giờ, kênh, tự duyệt
      const l = m.lichTuDong;
      patchConfig({ lichTuDong: { bat: !!l.bat, tuDuyet: !!l.tuDuyet, soNgay: +l.soNgay || 7, moiNgay: +l.moiNgay || 1, gio: clip(l.gio, 5) || "19:00", chuDe: clip(l.chuDe, 500), model: clip(l.model, 100), kenh: Array.isArray(l.kenh) ? l.kenh.map(String) : [] } });
      if (!l.chayNgay) return ctx.json(200, { kenhDang: listPostChannels() });
      try { return ctx.json(200, { kenhDang: listPostChannels(), so: await schedulePosts.lapNgay() }); } catch (e) { return ctx.json(400, { loi: e.message }); }
    }
    if (m.prompt !== undefined && m.ma) {   // system prompt AI riêng cho kênh — không phải bí mật nên trả ra được
      patchConfig({ dangBai: { ...posting, prompt: { ...(config.get().dangBai?.prompt || {}), [String(m.ma)]: String(m.prompt).slice(0, 4000) } } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.xoa) {
      const [kind, id] = String(m.xoa).split(/:(.*)/s);
      if (kind === "fb") patchConfig({ facebook: { ...config.get().facebook, pages: config.get().facebook.pages.filter((t) => t.id !== id) } });
      else if (kind === "ig") patchConfig({ facebook: { ...config.get().facebook, pages: config.get().facebook.pages.map((t) => t.ig === id ? { ...t, ig: undefined, igTen: undefined } : t) } });
      else patchConfig({ dangBai: { ...posting, telegram: posting.telegram.filter((t) => t.id !== id), wordpress: posting.wordpress.filter((t) => t.id !== id), threads: posting.threads.filter((t) => t.id !== id), trinhDuyet: posting.trinhDuyet.filter((t) => t.id !== id) } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.dangNhap) {   // mở lại cửa sổ đăng nhập cho kênh trình duyệt
      const browserChannel = posting.trinhDuyet.find((x) => "td:" + x.id === m.dangNhap);
      if (!browserChannel) return ctx.json(404, { loi: "Không thấy kênh." });
      try { await browserPool.openLogin(browserChannel.id, browserChannel.loai); } catch (e) { return ctx.json(400, { loi: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (BROWSER_KINDS[m.loai]) {
      const browserChannel = { id: m.loai + "-" + Date.now().toString(36), loai: m.loai, ten: clip(m.ten, 80) || BROWSER_KINDS[m.loai].name, dn: false };
      try { await browserPool.openLogin(browserChannel.id, browserChannel.loai); } catch (e) { return ctx.json(400, { loi: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      patchConfig({ dangBai: { ...posting, trinhDuyet: [...posting.trinhDuyet, browserChannel] } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    const connect = Object.hasOwn(CONNECTORS, m.loai) ? CONNECTORS[m.loai] : null;
    if (!connect) return ctx.json(400, { loi: "Loại kênh không hỗ trợ." });
    const error = await connect(m, posting);
    if (error) return ctx.json(400, { loi: error });
    return ctx.json(200, { kenhDang: listPostChannels() });
  });
}
