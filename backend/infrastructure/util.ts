import crypto from "node:crypto";

export const nowIso = () => new Date().toISOString();

export function id(prefix = "id") {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

/** Excel/Sheets chạy ô bắt đầu bằng = + - @ như công thức; thêm ' trừ khi là số. */
export function noFormula(s: string) {
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? "'" + s : s;
}

export function safeJson(text: string, fallback: unknown = null): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function truncate<T>(s: T, n = 200_000): T | string {
  if (typeof s !== "string") return s;
  return s.length > n ? `${s.slice(0, n)}\n…[truncated ${s.length - n} chars]` : s;
}

/** Parse "a=1; b=2" or [{name,value}] or {a:"1"} into a plain cookie map. */
export function parseCookies(input: unknown): Record<string, string> {
  if (!input) return {};
  if (Array.isArray(input)) {
    const out: Record<string, string> = {};
    for (const c of input) {
      if (c && typeof c.name === "string" && c.name) out[c.name] = String(c.value ?? "");
    }
    return out;
  }
  if (typeof input === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(input)) out[k] = String(v ?? "");
    return out;
  }
  const out: Record<string, string> = {};
  for (const part of String(input).split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}

export function cookieHeader(cookies: Record<string, string> = {}) {
  return Object.entries(cookies)
    .filter(([k]) => k)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

/** Merge Set-Cookie response headers into a cookie map. */
export function mergeSetCookie(cookies: Record<string, string>, setCookieHeaders: string | string[] = []) {
  const next = { ...cookies };
  for (const line of ([] as string[]).concat(setCookieHeaders || [])) {
    const first = String(line).split(";")[0];
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name) continue;
    if (/max-age=0/i.test(line) || /expires=thu, 01 jan 1970/i.test(line)) delete next[name];
    else next[name] = value;
  }
  return next;
}

const FILTERS: Record<string, (value: unknown) => string | undefined> = {
  url: (v) => encodeURIComponent(String(v)),
  raw: (v) => String(v),
  json: (v) => JSON.stringify(v),
  b64: (v) => Buffer.from(String(v)).toString("base64"),
  num: (v) => String(Number(v)),
  bool: (v) => (v ? "true" : "false"),
};

/**
 * Render a template with {{var}} and {{var|filter}} placeholders.
 * Unknown vars throw with a clear message so ops fail loudly rather than silently
 * posting empty content.
 */
export function renderTemplate<T>(template: T, vars: Record<string, unknown> = {}, { strict = true } = {}): string | T {
  if (template == null) return template;
  return String(template).replace(/\{\{([^}]+)\}\}/g, (_, expr: string) => {
    const [keyRaw, filterRaw] = expr.split("|").map((s) => s.trim());
    const key = keyRaw;
    const value = key.split(".").reduce<unknown>((acc, k) => (acc == null ? undefined : (acc as Record<string, unknown>)[k]), vars);
    if (value === undefined || value === null) {
      if (strict) throw new Error(`missing variable: ${key}`);
      return "";
    }
    const filter = filterRaw && FILTERS[filterRaw];
    return filter ? String(filter(value)) : String(value);
  });
}

export function maskSecret(value: unknown, keep = 4) {
  const s = String(value ?? "");
  if (s.length <= keep * 2) return "***";
  return `${s.slice(0, keep)}…${s.slice(-keep)}`;
}

export function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Mảng chuỗi sạch từ mảng hoặc văn bản nhiều dòng (bỏ dòng trống, cắt khoảng trắng). */
export const splitLines = (v: unknown): string[] => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).trim()).filter(Boolean);

/** Chữ thường, bỏ dấu tiếng Việt (đ → d) để so khớp từ khoá. */
export const foldVi = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

/** Lấy trường theo thứ tự: giá trị mới nhập → giá trị cũ → mặc định (dùng khi sửa bản ghi). */
export const fieldPicker = (input: Record<string, any>, prev: Record<string, any> = {}) =>
  (k: string, def?: any) => (input[k] !== undefined ? input[k] : prev[k] !== undefined ? prev[k] : def);

/** Thông báo lỗi có thể chép từ CLI: bỏ email tài khoản trước khi hiện hoặc lưu. */
export const hideEmail = (text: string) => text.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]");
