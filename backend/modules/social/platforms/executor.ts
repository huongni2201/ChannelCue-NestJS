import { asError } from "../../../infrastructure/errors.js";
import crypto from "node:crypto";
import { cookieHeader, parseCookies, renderTemplate, truncate } from "../../../infrastructure/util.js";
import { createLogger, errorMeta, sanitizeUrl } from "../../../infrastructure/logger.js";
import { http } from "../../../infrastructure/http.js";
import { getPacks } from "./ops.js";

const execLog = createLogger("executor");

/**
 * Default Zalo service hosts (fallback until /api/login/getServerInfo returns
 * the real zpw_service_map_v3 for the signed-in session).
 */
export const ZALO_DEFAULT_SERVICES = {
  friend: "https://friend.chat.zalo.me",
  group: "https://group.chat.zalo.me",
  jr: "https://jr.chat.zalo.me",
  id: "https://id.zalo.me",
  wpa: "https://wpa.chat.zalo.me",
  media: "https://media.chat.zalo.me",
  file: "https://file.chat.zalo.me",
  board: "https://board.chat.zalo.me",
  poll: "https://poll.chat.zalo.me",
  chat: "https://chat.zalo.me",
  profile: "https://profile.zalo.me",
  sapi: "https://sapi.zalo.me",
};

/**
 * Zalo web encrypts `params` with AES-256-CBC, zero IV, PKCS7, key = secretKey
 * (UTF-8; md5 fallback when the key is not exactly 32 bytes). Output is base64.
 * Matches encodeAES() recovered from the n8n Zalo SDK (`zalo-api` bundled lib).
 */
export function encodeZaloParams(secretKey: string, payload: Record<string, any>) {
  const plaintext = JSON.stringify(payload ?? {});
  let keyBytes = Buffer.from(String(secretKey), "utf8");
  if (keyBytes.length !== 32) keyBytes = crypto.createHash("md5").update(keyBytes).digest();
  const iv = Buffer.alloc(16, 0);
  const cipher = crypto.createCipheriv("aes-256-cbc", keyBytes, iv);
  const out = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return out.toString("base64");
}

/**
 * Coerce a UI string into the JSON type an op declares. Union type strings
 * like "string | number | boolean | object" are treated as "leave as-is" so an
 * ID that looks numeric is never silently turned into a number.
 */
function coerceParam(value: unknown, type = "string") {
  if (value === undefined || value === null || value === "") return undefined;
  const raw = String(type || "").toLowerCase().trim();
  const isUnion = raw.includes("|");
  const t = isUnion ? "" : raw;
  if (t === "json" || t === "object" || t === "array") {
    if (typeof value === "object") return value;
    const str = String(value).trim();
    if ((str.startsWith("{") && str.endsWith("}")) || (str.startsWith("[") && str.endsWith("]"))) {
      try { return JSON.parse(str); } catch { return value; }
    }
    return value;
  }
  if ((t === "number" || t === "int" || t === "float") && typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  if (t === "bool" || t === "boolean") {
    if (value === "true" || value === true) return true;
    if (value === "false" || value === false) return false;
  }
  return value;
}
import { requestViaProxy, normalizeProxy } from "./proxy.js";

const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Header đưa vào kết quả chạy (được lưu vào lịch sử): giấu cookie và token. */
export function redactHeaders(headers: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, /^(set-)?cookie$|^(proxy-)?authorization$/i.test(k) ? "***" : v]));
}

// Tên miền được nhận cookie của từng nền tảng (khớp chính nó hoặc tên miền con).
const COOKIE_DOMAINS: Record<string, string[]> = {
  facebook: ["facebook.com", "messenger.com"],
  tiktok: ["tiktok.com"],
  zalo: ["zalo.me"],
  chatgpt: ["chatgpt.com", "openai.com"],
  gemini: ["google.com"],
  muse: ["muse.ai", "meta.ai"],
};

export function ownsHost(platform: string, host: string) {
  if (!host) return false;
  if (COOKIE_DOMAINS[platform]) return COOKIE_DOMAINS[platform].some((d) => host === d || host.endsWith("." + d));
  // Nền tảng thêm bằng file JSON: chỉ đúng các host manifest khai báo.
  return (getPacks()[platform]?.hosts || []).includes(host);
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function originFor(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const enc = new TextEncoder();

type Upload = { field: string; filename: string; contentType: string; base64: string };
function buildMultipart(fields: Record<string, string> = {}, files: Upload[] = []) {
  const boundary = `----RevidAPI${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  const chunks: Uint8Array[] = [];
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const file of files) {
    const bytes = Buffer.from(file.base64 || "", "base64");
    chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field || "file"}"; filename="${file.filename || "file.bin"}"\r\nContent-Type: ${file.contentType || "application/octet-stream"}\r\n\r\n`));
    chunks.push(bytes, enc.encode("\r\n"));
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

/**
 * Build the final request (URL, method, headers, body) for an op without
 * sending it. Used by both the local executor and the browser bridge.
 */
export function prepareRequest({ account, op, params = {}, settings = {} as { zaloServiceMap?: Record<string, string>; requestTimeoutMs?: number }, extraHeaders = {}, includeCookieHeader = true }: {
  account: Record<string, any>;
  op: Record<string, any>;
  params?: Record<string, any>;
  settings?: Record<string, any>;
  extraHeaders?: Record<string, any>;
  includeCookieHeader?: boolean;
}) {
  // Apply manifest defaults for anything the caller left empty.
  const withDefaults = { ...params };
  for (const p of op.params || []) {
    if (p.default === undefined) continue;
    if (withDefaults[p.name] === undefined || withDefaults[p.name] === null || withDefaults[p.name] === "") {
      withDefaults[p.name] = p.default;
    }
  }
  params = withDefaults;

  const cookies = { ...(account.cookies || {}) };
  const cookiesObj = parseCookies(cookies);
  const userAgent = account.userAgent || DEFAULT_UA;

  const vars: Record<string, any> = {
    ...params,
    cookie: cookiesObj,
    cookies: cookiesObj,
    account: { id: account.id, label: account.label, platform: account.platform, userAgent },
    docIds: account.docIds || op.docIds || {},
    env: { userAgent },
  };
  if (op.docIds) vars.docIds = { ...op.docIds, ...vars.docIds };

  const extra = account.extra || {};
  vars.extra = extra;
  vars.secretKey = extra.zaloSecretKey || "";

  // Resolve {svc:key} virtual hosts (Zalo service map).
  let rawUrl = op.url || "";
  if (rawUrl.includes("{svc:")) {
    const serviceMap = { ...ZALO_DEFAULT_SERVICES, ...(settings.zaloServiceMap || {}), ...(extra.serviceMap || {}) };
    rawUrl = rawUrl.replace(/\{svc:([\w.-]+)\}/g, (_: string, key: string) => {
      const host = serviceMap[key];
      if (!host) {
        throw new Error(`Chưa biết host cho service "${key}". Cập nhật map trong Tài khoản → Sửa → extra.serviceMap.`);
      }
      return host;
    });
  }

  // Cookie, token và khoá phiên chỉ được gửi tới tên miền của chính nền tảng. URL lạ (custom op, {{url}})
  // vẫn chạy nhưng không mang bí mật nào. Xét host trên bản render không có bí mật để giá trị cookie không đổi được host.
  const ownHost = ownsHost(account.platform, hostOf(renderTemplate(rawUrl, { ...vars, cookie: {}, cookies: {}, extra: {}, secretKey: "" }, { strict: false })));
  if (!ownHost) Object.assign(vars, { cookie: {}, cookies: {}, extra: {}, secretKey: "" });
  let url = renderTemplate(rawUrl, vars);
  if (ownHost && !ownsHost(account.platform, hostOf(url))) throw new Error("URL của op đổi sang tên miền khác sau khi điền cookie");

  // Facebook Graph API authenticates with a user/page access token, not the
  // browser cookie jar. Inject it when the account carries one.
  if (account.platform === "facebook" && /(^|\.)graph\.facebook\.com$/.test(hostOf(url))) {
    const token = extra.accessToken || extra.fbAccessToken;
    if (token && !/[?&]access_token=/.test(url)) {
      url += (url.includes("?") ? "&" : "?") + `access_token=${encodeURIComponent(token)}`;
    }
  }
  const method = (op.method || "GET").toUpperCase();

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(op.headers || {})) {
    headers[k.toLowerCase()] = String(renderTemplate(v, vars, { strict: false }));
  }
  headers["user-agent"] ||= userAgent;
  headers["accept-language"] ||= "vi-VN,vi;q=0.9,en;q=0.8";
  const origin = originFor(url);
  if (origin && op.origin !== false) {
    headers["origin"] ||= origin;
    headers["referer"] ||= `${origin}/`;
  }
  // Navigation-style ops: add Chrome client hints matching the UA version.
  if (headers["sec-fetch-mode"] === "navigate") {
    const ver = /Chrome\/(\d+)/.exec(headers["user-agent"] || "")?.[1];
    if (ver && !headers["sec-ch-ua"]) {
      headers["sec-ch-ua"] = `"Chromium";v="${ver}", "Google Chrome";v="${ver}", "Not.A/Brand";v="99"`;
      headers["sec-ch-ua-mobile"] = /Mobile/.test(headers["user-agent"]) ? "?1" : "?0";
      const ua = headers["user-agent"];
      headers["sec-ch-ua-platform"] = /Windows/.test(ua) ? '"Windows"' : /Android/.test(ua) ? '"Android"' : /Mac OS X/.test(ua) ? '"macOS"' : '"Linux"';
    }
  }
  for (const [k, v] of Object.entries(extraHeaders)) headers[k.toLowerCase()] = v;

  const cookieStr = ownHost ? cookieHeader(cookiesObj) : "";
  if (cookieStr && includeCookieHeader) headers["cookie"] = cookieStr;

  let body: string | Buffer | Uint8Array | null = null;
  let files: Upload[] | null = null;
  if (method !== "GET" && method !== "HEAD") {
    if (op.bodyType === "multipart" || (op.params || []).some((p: { type: string; name: string }) => p.type === "file" && params[p.name])) {
      const fields: Record<string, string> = {};
      files = [];
      for (const p of op.params || []) {
        const val = params[p.name];
        if (val === undefined || val === null) continue;
        if (p.type === "file") {
          files.push({
            field: p.name,
            filename: val.filename || `${p.name}.bin`,
            contentType: val.contentType || "application/octet-stream",
            base64: val.base64 || "",
          });
        } else {
          fields[p.name] = typeof val === "object" ? JSON.stringify(val) : String(val);
        }
      }
      if (op.staticFields) Object.assign(fields, op.staticFields);
      const mp = buildMultipart(fields, files);
      body = mp.body;
      headers["content-type"] = mp.contentType;
    } else if (op.wire === "aes-params") {
      const secretKey = extra.zaloSecretKey;
      if (!secretKey) {
        throw new Error(
          "Zalo cần secretKey của phiên đăng nhập. Thêm ở Tài khoản → Sửa → Extra (zaloSecretKey), hoặc chuyển sang chế độ \"Chạy trong trình duyệt\"."
        );
      }
      const payload: Record<string, unknown> = {};
      for (const p of op.params || []) {
        const val = coerceParam(params[p.name], p.type);
        if (val !== undefined) payload[p.name] = val;
      }
      for (const [k, v] of Object.entries(extra.zaloPayload || {})) payload[k] = v;
      body = `params=${encodeURIComponent(encodeZaloParams(secretKey, payload))}`;
      headers["content-type"] = "application/x-www-form-urlencoded";
      headers["zpw_ver"] ||= String(extra.zpwVer || 631);
      headers["zpw_type"] ||= String(extra.zpwType || 30);
      if (!headers["accept"]) headers["accept"] = "application/json, text/plain, */*";
      if (!headers["origin"]) headers["origin"] = "https://chat.zalo.me";
      if (!headers["referer"]) headers["referer"] = "https://chat.zalo.me/";
    } else if (op.bodyFromParams) {
      const payload: Record<string, unknown> = {};
      for (const p of op.params || []) {
        const val = params[p.name];
        if (val === undefined || val === null || val === "") continue;
        if (op.url.includes(`{{${p.name}}}`)) continue; // path/query param, not body
        payload[p.name] = coerceParam(val, p.type);
      }
      for (const [k, v] of Object.entries(extra.payload || {})) payload[k] = v;
      body = JSON.stringify(payload);
      headers["content-type"] ||= "application/json";
    } else if (op.bodyTemplate != null) {
      const rendered = renderTemplate(op.bodyTemplate, vars);
      body = rendered;
      if (!headers["content-type"]) {
        headers["content-type"] = op.bodyType === "json" || rendered.trim().startsWith("{") || rendered.trim().startsWith("[")
          ? "application/json"
          : "application/x-www-form-urlencoded";
      }
    }
  }


  return { url, method, headers, body, cookies, userAgent };
}

const DOMAIN_CHECK_REDIRECT = /^https:\/\/(www|web|m)\.facebook\.com\/[^?#]*\?.*\b_rdc=1\b/;

/**
 * Execute one operation manifest against a signed-in account.
 * Returns the network result and only the cookies the server set (never mutates the account):
 * the caller merges them into the jar as it is *then*, so a login done meanwhile is kept.
 */
export async function executeOp({ account, op, params = {}, settings = {} as { zaloServiceMap?: Record<string, string>; requestTimeoutMs?: number }, extraHeaders = {} }: {
  account: Record<string, any>;
  op: Record<string, any>;
  params?: Record<string, any>;
  settings?: Record<string, any>;
  extraHeaders?: Record<string, any>;
}) {
  const prepared = prepareRequest({ account, op, params, settings, extraHeaders });
  const { url, method, headers } = prepared;
  const body = prepared.body;
  const timeoutMs = Number(op.timeoutMs || account.timeoutMs || settings.requestTimeoutMs || 30000);
  const started = Date.now();
  let status = 0;
  let statusText = "";
  let respHeaders: Record<string, unknown> = {};
  let bodyText = "";
  const setCookies: string[] = [];

  const send = async (target: string) => {
    if (account.proxy) {
      const resp = await requestViaProxy(account.proxy, { url: target, method, headers, body, timeoutMs });
      status = resp.status;
      statusText = resp.statusText;
      respHeaders = resp.headers;
      bodyText = resp.bodyBuffer.toString("utf8");
    } else {
      const resp = await http.request({
        url: target, method, headers, data: body, timeout: timeoutMs,
        maxRedirects: op.redirect === "manual" ? 0 : 20, responseType: "arraybuffer",
      });
      status = resp.status;
      statusText = resp.statusText;
      respHeaders = typeof resp.headers.toJSON === "function" ? resp.headers.toJSON() : resp.headers;
      bodyText = Buffer.from(resp.data).toString("utf8");
      target = resp.request?.res?.responseUrl || target;
    }
    // Cookie do tên miền lạ đặt không được trộn vào tài khoản.
    if (ownsHost(account.platform, hostOf(target))) setCookies.push(...([] as string[]).concat((respHeaders["set-cookie"] as string | string[] | undefined) || []));
  };

  try {
    execLog.debug(`Thực thi ${method} ${sanitizeUrl(url)}`, { platform: account.platform, accountId: account.id, opId: op.id, viaProxy: Boolean(account.proxy) });
    await send(url);
    // Facebook hay chuyển /me sang web./m. kèm _rdc=1 (kiểm tra tên miền), chưa phải kết luận đăng nhập:
    // đi tiếp tối đa 3 bước để thấy đích thật. Chỉ theo khi vẫn ở host facebook.com và op đang đòi verdict.
    for (let hop = 0; hop < 3 && op.expect?.authOkLocation && status >= 300 && status < 400; hop++) {
      const next = DOMAIN_CHECK_REDIRECT.test(String(respHeaders["location"] || "")) ? String(respHeaders["location"]) : "";
      if (!next) break;
      await send(next);
    }
  } catch (caught) {
    const err = asError(caught);
    const durationMs = Date.now() - started;
    const errorMsg = err.code === "ECONNABORTED" || err.code === "ETIMEDOUT" ? `timeout sau ${timeoutMs}ms` : err.message;
    execLog.warn(`Lỗi kết nối ${method} ${sanitizeUrl(url)}: ${errorMsg}`, errorMeta(err, { platform: account.platform, accountId: account.id, opId: op.id, durationMs }));
    return {
      ok: false,
      status: 0, statusText: errorMsg, body: "", headers: {}, request: undefined,
      error: errorMsg,
      durationMs,
      setCookies: [] as string[],
    };
  }

  const expect = op.expect || {};
  let ok = status >= 200 && status < 400;
  if (expect.status && !expect.status.includes(status)) ok = false;
  if (expect.notStatus && expect.notStatus.includes(status)) ok = false;
  if (expect.contains && !bodyText.includes(expect.contains)) ok = false;
  if (expect.notContains && bodyText.includes(expect.notContains)) ok = false;
  // Session verdict for login checks: "ok" | "expired" | "blocked".
  let verdict;
  let error;
  if (expect.authFailLocation) {
    const location = String(respHeaders["location"] || "");
    const isRedirect = status >= 300 && status < 400;
    if (isRedirect && new RegExp(expect.authFailLocation).test(location)) {
      ok = false;
      verdict = "expired";
      error = `Hết phiên / bị checkpoint (chuyển hướng về ${location})`;
    } else if (isRedirect && expect.authOkLocation && !new RegExp(expect.authOkLocation).test(location)) {
      // Signed-in accounts redirect /me to their profile page. A redirect
      // anywhere else (usually the bare homepage) means no live session —
      // Facebook serves that 302 even for garbage cookies.
      ok = false;
      verdict = "expired";
      error = `Không còn phiên đăng nhập (chuyển hướng về ${location || "trang khác"})`;
    } else if (status >= 400 || status === 0) {
      ok = false;
      verdict = "blocked";
      error = `HTTP ${status}: nền tảng chặn request (không phải hết phiên) — thử chạy trong trình duyệt của app`;
    } else if (ok) {
      verdict = "ok";
    }
  }
  if (expect.jsonError === true) {
    try {
      const parsed = JSON.parse(bodyText);
      if (parsed && (parsed.error || parsed.errors)) ok = false;
    } catch {
      /* not json */
    }
  }

  return {
    ok,
    ...(verdict ? { verdict } : {}),
    ...(error ? { error } : {}),
    status,
    statusText,
    durationMs: Date.now() - started,
    headers: redactHeaders(Object.fromEntries(Object.entries(respHeaders).map(([k, v]) => [k, Array.isArray(v) ? v : String(v)]))),
    body: truncate(bodyText),
    setCookies,
    request: {
      method,
      url,
      headers: redactHeaders(headers),
      bodyPreview: body ? truncate(typeof body === "string" ? body : `[binary ${body.length} bytes]`, 2000) : null,
    },
  };
}

export function maskProxy(proxy: unknown): string {
  let url = String(proxy || "");
  // Dữ liệu cũ lưu dạng user:pass@host hoặc host:port:user:pass: đưa về URL rồi mới che.
  try { url = normalizeProxy(url); } catch { /* sai định dạng: che phần trước @ bên dưới */ }
  return url.replace(/^([a-z0-9]+:\/\/)?[^/]*@/i, "$1***@");
}

/** Bản gửi ra giao diện: không kèm `extra` (token, khoá phiên), cookie và mật khẩu proxy bị che. */
export function maskAccount(account: Record<string, any>): Record<string, any> {
  if (!account) return account;
  const { extra, ...rest } = account;
  return {
    ...rest,
    proxy: maskProxy(account.proxy),
    cookies: Object.fromEntries(Object.entries(account.cookies || {}).map(([k, v]) => [k, `${String(v).slice(0, 4)}***`])),
    hasExtra: Boolean(extra && Object.keys(extra).length),
    extraKeys: Object.keys(extra || {}),
  };
}