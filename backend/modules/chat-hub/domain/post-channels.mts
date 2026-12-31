import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
import { FACEBOOK_GRAPH as GRAPH } from "../lib/facebook-graph.mjs";
import { BROWSER_KINDS } from "../lib/browser.mjs";
import { keepIfMasked } from "../config.mjs";
import { pageFieldId } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";

// Kênh đăng bài (Fanpage, Instagram, Threads, Telegram, WordPress, kênh trình duyệt). Mỗi loại là một PostChannelKind
// gom đủ 4 việc: liệt kê, tìm theo mã, đăng, nối/gỡ. Thêm loại mới = thêm một phần tử vào `kinds` ở createPostChannels.
// Mã kênh `ma` = "<prefix>:<id>" (vd "fb:123") và khóa trong config.json giữ nguyên để dữ liệu cũ vẫn chạy.

const THREADS = "https://graph.threads.net/v1.0/";
const clip = (value: unknown, max = 300) => String(value || "").trim().slice(0, max);
const fetchJson = (url: string) => http.get(url, { timeout: 20e3 }).then(jsonBody, (e) => ({ error: { message: e.message } }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type PostBody = { content: string; image?: string; media?: string[] };
/** Ảnh/video của bài: `media` (nhiều link) nếu có, không thì `anh` cũ. */
const mediaOf = (b: PostBody): string[] => (b.media?.length ? b.media : b.image ? [b.image] : []);
const isVideoUrl = (u: string) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(u);
/** Kênh chỉ biết một ảnh (`anh`): lấy ảnh đầu trong media của bài, bỏ qua video. */
const asImage = (b: PostBody): PostBody => ({ ...b, image: mediaOf(b).find((u) => !isVideoUrl(u)) });
/** { id } khi đăng được, { loi } khi lỗi — kênh API và kênh trình duyệt trả cùng dạng. */
type PublishResult = { id?: string; link?: string; error?: string; pending?: boolean; unknown?: boolean };   // cho: đã gửi, nền tảng còn xử lý; chuaRo: không biết kênh đã nhận chưa
const UNSURE = "Chưa rõ đã đăng chưa (quá hạn hoặc mất kết nối sau khi gửi) — kiểm tra trên trang trước khi đăng lại. Nếu chưa có bài thì tạo bài mới, duyệt lại bài này không đăng kênh này";
/** Yêu cầu có thể đã tới máy chủ. Mã khác (không tìm thấy máy chủ, bị từ chối kết nối, lỗi chứng chỉ) là chưa gửi. */
const MAYBE_SENT = /^(ECONNABORTED|ETIMEDOUT|ECONNRESET|EPIPE|ERR_NETWORK|ERR_BAD_RESPONSE)$/;
const sendError = (caught: unknown): PublishResult => { const e = asError(caught); return MAYBE_SENT.test(e.code || "") ? { error: UNSURE, unknown: true } : { error: e.message }; };
/** POST lên kênh đăng; cổng trung gian báo quá hạn (502/504/524) cũng là "chưa rõ". */
async function send(url: string, body: unknown, config: Parameters<typeof http.post>[2]) {
  const r = await http.post(url, body, config);
  if ([502, 504, 524].includes(r.status)) throw Object.assign(new Error("HTTP " + r.status), { code: "ERR_BAD_RESPONSE" });
  return r;
}
/** `blocked` = vì sao Kênh Chat không được đăng lên kênh này; vẫn liệt kê để gỡ được. */
export type PostChannelInfo = { code: string; name: string; kind: string; expiresAt?: number; loggedIn?: boolean; prompt?: string; blocked?: string };
/** Bản sao `dangBai` đã chuẩn hóa: các connector sửa nó rồi ghi lại bằng patchConfig({ dangBai }). */
type Posting = { prompt: Record<string, string>; telegram: any[]; wordpress: any[]; threads: any[]; browser: any[]; buffer: any[]; bufferKey: string };
type Connect = (m: Record<string, any>) => Promise<string | null>;

interface PostChannelKind {
  prefix: string;
  /** Giá trị `loai` trong yêu cầu nối kênh mà loại này xử lý; để trống nếu không có luồng nối riêng (Instagram đi kèm Fanpage). */
  connectAs?: readonly string[];
  list(): Omit<PostChannelInfo, "prompt">[];
  find(id: string): { name: string; blocked?: string; publish(body: PostBody): Promise<PublishResult>; status?(postId: string): Promise<PublishResult> } | undefined;
  /** Phần cấu hình cần ghi để gỡ kênh `id`. */
  remove(id: string): Record<string, unknown>;
  connect?: Connect;
}

export function createPostChannels({ getConfig, patchConfig, browserPool }: { getConfig: () => any; patchConfig: (p: Record<string, unknown>) => void; browserPool?: any }) {
  const posting = (): Posting => {
    const p = getConfig().publishing;
    return { prompt: p?.prompt || {}, telegram: [...(p?.telegram || [])], wordpress: [...(p?.wordpress || [])], threads: [...(p?.threads || [])], browser: [...(p?.browser || [])], buffer: [...(p?.buffer || [])], bufferKey: p?.bufferKey || "" };
  };
  const pages = () => getConfig().facebook?.pages || [];
  const patchPages = (next: Record<string, any>[]) => ({ facebook: { ...getConfig().facebook, pages: next } });
  // Kênh Chat luôn viết theo lĩnh vực mặc định nên chỉ đăng lên Page của lĩnh vực đó (Instagram đi theo Trang).
  const pageBlock = (page: Record<string, any>): { blocked?: string } =>
    pageFieldId(String(page.id)) === DEFAULT_FIELD_ID ? {} : { blocked: "Page này không thuộc lĩnh vực mặc định nên Kênh Chat không đăng." };
  function pageChannel(page: Record<string, any>, name: string, publish: (body: PostBody) => Promise<PublishResult>) {
    const { blocked } = pageBlock(page);
    return { name, blocked, publish: blocked ? async () => { throw new Error(blocked); } : publish };
  }

  // ---- Đăng bài ----
  async function postForm(url: string, form: Record<string, string>) {
    const r = await send(url, new URLSearchParams(form), { timeout: 60e3 });
    return r.data && typeof r.data === "object" ? r.data : { error: { message: "HTTP " + r.status } };
  }
  // Instagram/Threads: tạo container rồi publish; container ảnh có khi chưa sẵn, thử lại vài lần.
  async function publishTwoStep(createStep: {url: string; form: Record<string, string>}, publishUrl: string, token: string): Promise<PublishResult> {
    let container;
    // Mới tạo bản nháp: hỏng ở bước này thì chưa có gì lên trang.
    try { container = await postForm(createStep.url, { ...createStep.form, access_token: token }); }
    catch (caught) { return { error: asError(caught).message }; }
    if (!container.id) return { error: container.error?.message || "Không tạo được bài" };
    try {
      for (let i = 0; i < 6; i++) {
        await sleep(i ? 5e3 : 2e3);
        const published = await postForm(publishUrl, { creation_id: container.id, access_token: token });
        if (published.id) return { id: published.id };
        if (!/not ready|9007|chưa sẵn/i.test(JSON.stringify(published.error || {}))) return { error: published.error?.message || "Không xuất bản được" };
      }
      return { error: "Không xuất bản được sau 6 lần thử" };
    } catch (caught) { return sendError(caught); }
  }
  const postInstagram = (t: Record<string, any>, b: PostBody) => !b.image ? Promise.resolve({ error: "Instagram bắt buộc có ảnh — dán link ảnh cho bài này" })
    : publishTwoStep({ url: GRAPH + t.ig + "/media", form: { image_url: b.image, caption: b.content.slice(0, 2200) } }, GRAPH + t.ig + "/media_publish", t.token);
  const postThreads = (k: Record<string, any>, b: PostBody) => publishTwoStep({ url: THREADS + "me/threads", form: b.image ? { media_type: "IMAGE", image_url: b.image, text: b.content.slice(0, 500) } : { media_type: "TEXT", text: b.content.slice(0, 500) } },
    THREADS + "me/threads_publish", k.token);
  async function postFacebook(page: Record<string, any>, b: PostBody): Promise<PublishResult> {
    const form = new URLSearchParams({ access_token: page.token });
    if (b.image) { form.set("url", b.image); form.set("caption", b.content); } else form.set("message", b.content);
    try {
      const r = await send(GRAPH + page.id + (b.image ? "/photos" : "/feed"), form, { timeout: 60e3 });
      const d = jsonBody(r);
      return d.id ? { id: d.post_id || d.id } : { error: d.error?.message || "HTTP " + r.status };
    } catch (caught) { return sendError(caught); }
  }
  async function postTelegram(k: Record<string, any>, b: PostBody): Promise<PublishResult> {
    const text = b.content.slice(0, b.image ? 1024 : 4096);
    try {
      const r = await send(`https://api.telegram.org/bot${k.token}/${b.image ? "sendPhoto" : "sendMessage"}`,
        b.image ? { chat_id: k.chat, photo: b.image, caption: text } : { chat_id: k.chat, text: text }, { timeout: 60e3 });
      const d = jsonBody(r);
      return d.ok ? { id: String(d.result.message_id) } : { error: d.description || "HTTP " + r.status };
    } catch (caught) { return sendError(caught); }
  }
  async function postWordpress(k: Record<string, any>, b: PostBody): Promise<PublishResult> {
    const [head, ...body] = b.content.trim().split("\n");
    const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const html = (b.image ? `<p><img src="${esc(b.image)}" alt="" /></p>` : "") + body.join("\n").split(/\n{2,}/).filter((x) => x.trim()).map((x) => `<p>${esc(x).replace(/\n/g, "<br/>")}</p>`).join("");
    try {
      const r = await send(k.url + "/wp-json/wp/v2/posts", { title: head.slice(0, 200), content: html || esc(head), status: "publish" }, {
        timeout: 60e3, headers: { Authorization: "Basic " + Buffer.from(k.user + ":" + k.appPassword).toString("base64") } });
      const d = jsonBody(r);
      return d.id ? { id: String(d.id), link: d.link } : { error: d.message || "HTTP " + r.status };
    } catch (caught) { return sendError(caught); }
  }

  // Buffer (TikTok...): GraphQL một địa chỉ. Buffer tự tải video từ link công khai lúc đăng.
  async function bufferGql(key: string, query: string, variables = {}) {
    const r = await send("https://api.buffer.com", { query, variables }, { timeout: 60e3, headers: { Authorization: "Bearer " + key } });
    const d = jsonBody(r);
    if (d?.errors?.length) throw new Error(d.errors[0].message);
    if (r.status >= 400) throw new Error("HTTP " + r.status);
    return d?.data || {};
  }
  async function postBuffer(t: Record<string, any>, b: PostBody): Promise<PublishResult> {
    const media = mediaOf(b);
    if (t.service === "tiktok" && !media.some(isVideoUrl)) return { error: "TikTok bắt buộc có video — dán link video cho bài này" };
    try {
      const input = { channelId: t.id, text: b.content.slice(0, 2200), schedulingType: "automatic", mode: "shareNow",
        assets: media.map((url) => (isVideoUrl(url) ? { video: { url } } : { image: { url } })) };
      const d = await bufferGql(posting().bufferKey, "mutation CreatePost($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id } } ... on MutationError { message } } }", { input });
      return d.createPost?.post?.id ? { id: d.createPost.post.id, pending: true } : { error: d.createPost?.message || "Buffer không tạo được bài" };
    } catch (caught) { return sendError(caught); }
  }
  async function statusBuffer(_t: Record<string, any>, postId: string): Promise<PublishResult> {
    try {
      const d = await bufferGql(posting().bufferKey, "query PostStatus($input: PostInput!) { post(input: $input) { id status externalLink error { message } } }", { input: { id: postId } });
      const post = d.post;
      if (post?.status === "sent") return { id: postId, link: post.externalLink || "" };
      if (post?.status === "error") return { id: postId, error: post.error?.message || "Buffer báo lỗi khi đăng" };   // giữ id: kênh bị khoá, không đăng lại
      return { id: postId, pending: true };
    } catch { return { id: postId, pending: true }; }   // lỗi mạng/5xx lúc hỏi: vẫn đang chờ, tuyệt đối không mất id
  }

  // ---- Nối kênh: trả chuỗi lỗi hiển thị cho người dùng, hoặc null khi xong ----
  async function connectFacebookApp(m: Record<string, any>) {
    const appId = clip(m.appId, 40), secret = clip(m.appSecret, 100), userToken = clip(m.token, 800);
    if (!/^\d{5,}$/.test(appId) || !secret || !userToken) return "Cần App ID, App Secret và User Access Token.";
    const longLived = await fetchJson(`${GRAPH}oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${encodeURIComponent(secret)}&fb_exchange_token=${encodeURIComponent(userToken)}`);
    if (!longLived.access_token) return "Facebook không đổi được token: " + (longLived.error?.message || "không rõ");
    const accounts = await fetchJson(`${GRAPH}me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(longLived.access_token)}`);
    if (accounts.error) return "Facebook từ chối: " + accounts.error.message;
    if (!accounts.data?.length) return "Tài khoản này không quản lý Trang nào, hoặc token thiếu quyền pages_show_list / pages_manage_posts.";
    const existing = pages(), fetched = accounts.data.map((p: Record<string, any>) => ({ ...existing.find((x: { id: string }) => x.id === p.id), id: p.id, name: p.name, token: p.access_token, ig: p.instagram_business_account?.id, instagramName: p.instagram_business_account?.username }));
    patchConfig({ facebook: { ...getConfig().facebook, appId, appSecret: keepIfMasked(secret, getConfig().facebook?.appSecret), pages: [...existing.filter((x: { id: string }) => !fetched.some((y: { id: string }) => y.id === x.id)), ...fetched] } });
    return null;
  }
  async function connectFacebookPage(m: Record<string, any>) {
    const page = { id: clip(m.id, 40), name: clip(m.name, 80), token: clip(m.token, 600) };
    if (!/^\d{5,}$/.test(page.id) || !page.token) return "Cần ID Trang (dãy số) và Page Access Token.";
    // Chỉ kiểm token đúng Trang; đăng bài không cần quyền nhắn tin như findPage đòi.
    const me = await http.get(GRAPH + "me", { params: { fields: "id,name", access_token: page.token }, timeout: 15e3 }).then(jsonBody, (e) => ({ error: e }));
    if (me.error) return "Facebook từ chối token: " + me.error.message;
    if (String(me.id) !== page.id) return `Token này của "${me.name}" (ID ${me.id}), không phải Trang ${page.id}. Cần Page Access Token.`;
    page.name ||= me.name;
    patchConfig(patchPages([...getConfig().facebook.pages.filter((x: { id: string }) => x.id !== page.id), page]));
    return null;
  }
  async function connectThreads(m: Record<string, any>) {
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
    const p = posting();   // đọc sau khi chờ mạng để không ghi đè kênh vừa lưu
    p.threads = [...p.threads.filter((x) => x.id !== me.id), { id: me.id, name: me.username, token, expiresAt: expiresAt }];
    patchConfig({ publishing: p });
    return null;
  }
  async function connectTelegram(m: Record<string, any>) {
    const token = clip(m.token, 100) || getConfig().telegram?.token || "", chat = clip(m.chat, 100);
    if (!token || !chat) return "Cần Bot token và @kênh hoặc chat_id.";
    const r = await http.get(`https://api.telegram.org/bot${token}/getChat`, { params: { chat_id: chat }, timeout: 15e3 }).then(jsonBody, (e) => ({ description: e.message }));
    if (!r.ok) return "Telegram từ chối: " + (r.description || "không rõ") + ". Bot phải là admin của kênh.";
    const p = posting();
    p.telegram = [...p.telegram.filter((x) => x.chat !== chat), { id: String(r.result.id), name: clip(m.name, 80) || r.result.title || chat, token, chat }];
    patchConfig({ publishing: p });
    return null;
  }
  async function connectWordpress(m: Record<string, any>) {
    const url = clip(m.url, 200).replace(/\/+$/, ""), user = clip(m.user, 80), appPassword = clip(m.appPassword, 100);
    if (!/^https?:\/\//.test(url) || !user || !appPassword) return "Cần địa chỉ web, tên đăng nhập và Application Password.";
    const r = await http.get(url + "/wp-json/wp/v2/users/me", { params: { context: "edit" }, headers: { Authorization: "Basic " + Buffer.from(user + ":" + appPassword.replace(/\s+/g, "")).toString("base64") }, timeout: 20e3 })
      .then((x) => ({ ok: x.status < 400, j: jsonBody(x) }), (e) => ({ ok: false, j: { message: e.message } }));
    if (!r.ok) return "WordPress từ chối: " + (r.j.message || "sai tài khoản");
    const id = new URL(url).host, p = posting();
    p.wordpress = [...p.wordpress.filter((x) => x.id !== id), { id, name: clip(m.name, 80) || id, url, user, appPassword: appPassword.replace(/\s+/g, "") }];
    patchConfig({ publishing: p });
    return null;
  }
  async function connectBuffer(m: Record<string, any>) {
    const saved = posting().bufferKey, typed = clip(m.key, 200) || saved;   // không gửi khoá = dùng khoá đã lưu (BUFFER_API_KEY trong .env)
    if (!typed) return "Cần khoá API Buffer.";
    const key = keepIfMasked(typed, saved);
    try {
      const orgs = (await bufferGql(key, "query Orgs { account { organizations { id } } }")).account?.organizations || [];
      const channels = (await Promise.all(orgs.map((o: { id: string }) => bufferGql(key, "query Channels($organizationId: OrganizationId!) { channels(input: { organizationId: $organizationId }) { id name displayName service } }", { organizationId: o.id }))))
        .flatMap((d) => d.channels || []);
      const p = posting();
      p.bufferKey = key;
      p.buffer = channels.filter((c) => c.service === "tiktok").map((c) => ({ id: c.id, name: c.displayName || c.name, service: c.service }));
      patchConfig({ publishing: p });
      return p.buffer.length ? null : "Khoá đúng nhưng Buffer chưa có kênh TikTok nào — nối TikTok trong Buffer trước.";
    } catch (caught) { const e = asError(caught); return "Buffer từ chối khoá: " + e.message; }
  }
  async function connectBrowser(m: Record<string, any>) {
    const channel = { id: m.kind + "-" + Date.now().toString(36), kind: m.kind, name: clip(m.name, 80) || BROWSER_KINDS[m.kind].name, loggedIn: false };
    try { await browserPool.openLogin(channel.id, channel.kind); } catch (caught) { const e = asError(caught); return "Không mở được Chrome: " + e.message.split("\n")[0]; }
    const p = posting();
    patchConfig({ publishing: { ...p, browser: [...p.browser, channel] } });
    return null;
  }

  /** Loại lưu danh sách riêng trong `dangBai.<key>`: danh sách, tìm theo id và gỡ kênh giống hệt nhau. */
  function listedKind(key: "telegram" | "wordpress" | "threads" | "browser" | "buffer", o: {
    prefix: string; connectAs?: readonly string[]; connect?: Connect;
    info: (t: Record<string, any>) => Omit<PostChannelInfo, "code">; name: (t: Record<string, any>) => string; publish: (t: Record<string, any>, b: PostBody) => Promise<PublishResult>; status?: (t: Record<string, any>, postId: string) => Promise<PublishResult>;
  }): PostChannelKind {
    const entries = () => getConfig().publishing?.[key] || [];
    return {
      prefix: o.prefix, connectAs: o.connectAs, connect: o.connect,
      list: () => entries().map((t: { id: string }) => ({ code: o.prefix + ":" + t.id, ...o.info(t) })),
      find: (id) => { const t = entries().find((x: { id: string }) => x.id === id); return t && { name: o.name(t), publish: (b) => o.publish(t, b), status: o.status?.bind(o, t) }; },
      remove: (id) => { const p = posting(); return { publishing: { ...p, [key]: p[key].filter((t) => t.id !== id) } }; },
    };
  }

  const kinds: PostChannelKind[] = [
    { prefix: "fb", connectAs: ["facebook"], connect: (m) => (m.appSecret ? connectFacebookApp(m) : connectFacebookPage(m)),
      list: () => pages().map((t: { id: string; name: string }) => ({ code: "fb:" + t.id, name: t.name || "Fanpage " + t.id, kind: "facebook", ...pageBlock(t) })),
      find: (id) => { const t = pages().find((x: { id: string }) => x.id === id); return t && pageChannel(t, t.name || id, (b) => postFacebook(t, asImage(b))); },
      remove: (id) => patchPages(pages().filter((t: { id: string }) => t.id !== id)) },
    { prefix: "ig",   // Instagram đi kèm Trang Facebook: nối cùng Fanpage, gỡ chỉ xóa phần ig của Trang đó
      list: () => pages().filter((t: { ig: string }) => t.ig).map((t: { ig: string; instagramName: string }) => ({ code: "ig:" + t.ig, name: "@" + (t.instagramName || t.ig), kind: "instagram", ...pageBlock(t) })),
      find: (id) => { const t = pages().find((x: { ig: string }) => x.ig === id); return t && pageChannel(t, "Instagram " + (t.instagramName || id), (b) => postInstagram(t, asImage(b))); },
      remove: (id) => patchPages(pages().map((t: { ig: string }) => (t.ig === id ? { ...t, ig: undefined, instagramName: undefined } : t))) },
    listedKind("threads", { prefix: "th", connectAs: ["threads"], connect: connectThreads, info: (t) => ({ name: "@" + t.name, kind: "threads", expiresAt: t.expiresAt }), name: (t) => "Threads " + t.name, publish: (t, b) => postThreads(t, asImage(b)) }),
    listedKind("telegram", { prefix: "tg", connectAs: ["telegram"], connect: connectTelegram, info: (t) => ({ name: t.name, kind: "telegram" }), name: (t) => t.name, publish: (t, b) => postTelegram(t, asImage(b)) }),
    listedKind("wordpress", { prefix: "wp", connectAs: ["wordpress"], connect: connectWordpress, info: (t) => ({ name: t.name, kind: "wordpress" }), name: (t) => t.name, publish: (t, b) => postWordpress(t, asImage(b)) }),
    listedKind("browser", { prefix: "td", connectAs: Object.keys(BROWSER_KINDS).filter((k) => k !== "tiktok"), connect: connectBrowser, info: (t) => ({ name: t.name, kind: t.kind, loggedIn: !!t.loggedIn }), name: (t) => t.name,
      publish: (t, b) => browserPool.publish(t, b) }),
    listedKind("buffer", { prefix: "bf", connectAs: ["buffer"], connect: connectBuffer, info: (t) => ({ name: t.name, kind: t.service }), name: (t) => t.name, publish: postBuffer, status: statusBuffer }),
  ];
  const byPrefix = (code: string) => { const [prefix, id] = String(code).split(/:(.*)/s); return { kind: kinds.find((k) => k.prefix === prefix), id }; };

  return {
    posting,
    /** Mọi kênh đang nối, kèm system prompt riêng của từng kênh (không phải bí mật nên trả ra được). */
    list(): PostChannelInfo[] {
      const prompts = getConfig().publishing?.prompt || {};
      return kinds.flatMap((k) => k.list()).map((c) => ({ ...c, prompt: prompts[c.code] || "" }));
    },
    /** Kênh theo mã; undefined nếu đã gỡ, mã lạ, hoặc kênh trình duyệt khi máy chưa có trình duyệt. */
    find(code: string) {
      const { kind, id } = byPrefix(code);
      if (kind?.prefix === "td" && !browserPool) return undefined;
      return kind?.find(id);
    },
    /** Phần cấu hình cần ghi để gỡ kênh; null nếu mã không thuộc loại nào. */
    remove(code: string): Record<string, unknown> | null {
      const { kind, id } = byPrefix(code);
      return kind ? kind.remove(id) : null;
    },
    /** Hàm nối kênh cho giá trị `loai` của yêu cầu, hoặc null nếu không hỗ trợ. */
    connectorFor(kind: string): Connect | null {
      return kinds.find((k) => k.connectAs?.includes(kind))?.connect ?? null;
    },
  };
}
