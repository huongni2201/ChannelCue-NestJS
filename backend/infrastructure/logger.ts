import fs from "node:fs";
import path from "node:path";
import { id, nowIso } from "./util.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  id: string;
  at: string;
  level: LogLevel;
  scope?: string;
  message: string;
  meta?: unknown;
}

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const SECRET_KEY = /cookie|token|secret|password|passwd|api_?key|apikey|authorization|^xs$|^c_user$|^fr$|^datr$/i;
const SENSITIVE_QUERY = /([?&](?:access_token|fb_exchange_token|refresh_token|input_token|token|api_key|apikey|client_secret|appsecret_proof|secret|password|auth|key)=)([^&#\s"\\]+)/gi;
const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROTATED_FILES = 3;

function normalizeLevel(raw: unknown): LogLevel {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "debug" || s === "info" || s === "warn" || s === "error") return s;
  return "info";
}

let currentLevel: LogLevel =
  process.env.LOG_LEVEL
    ? normalizeLevel(process.env.LOG_LEVEL)
    : process.env.DEBUG === "1" || process.env.DEBUG === "true"
      ? "debug"
      : "info";

let logDir: string | null = process.env.LOG_DIR ? path.resolve(process.env.LOG_DIR) : null;
let logSink: ((entry: LogEntry) => void) | null = null;
let dirReady = false;
let writesSinceRotateCheck = 0;
let fileQueue: Promise<void> = Promise.resolve();

const REPEAT_WINDOW_MS = 60 * 60_000;
const repeats = new Map<string, { at: number; skipped: number }>();

/** warn/error giống hệt trong 1 giờ chỉ ghi lần đầu. Trả về số lần đã bỏ qua, hoặc null nếu lần này cũng bỏ. */
function repeatCount(key: string): number | null {
  const now = Date.now();
  const seen = repeats.get(key);
  if (seen && now - seen.at < REPEAT_WINDOW_MS) {
    seen.skipped++;
    return null;
  }
  if (repeats.size >= 500) repeats.clear();
  repeats.set(key, { at: now, skipped: 0 });
  return seen?.skipped ?? 0;
}

export function getLogLevel(): LogLevel {
  return currentLevel;
}

export function setLogLevel(level: unknown): LogLevel {
  currentLevel = normalizeLevel(level);
  return currentLevel;
}

export function setLogDir(dir: string | null) {
  logDir = dir ? path.resolve(dir) : null;
  dirReady = false;
}

export function setLogSink(sink: ((entry: LogEntry) => void) | null) {
  logSink = sink;
}

export function sanitizeUrl(raw: string): string {
  return String(raw || "").replace(SENSITIVE_QUERY, "$1[ẩn]");
}

export function redact(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return sanitizeUrl(v);
  if (v == null || typeof v !== "object") return v;
  if (depth > 4) return "[…]";
  if (v instanceof Error) {
    return {
      name: v.name,
      message: sanitizeUrl(v.message),
      stack: v.stack ? sanitizeUrl(v.stack.split("\n").slice(0, 8).join("\n")) : undefined,
      ...((v as { code?: unknown }).code !== undefined ? { code: (v as { code?: unknown }).code } : {}),
    };
  }
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = SECRET_KEY.test(k) ? "[ẩn]" : redact(x, depth + 1);
  }
  return out;
}

export function errorMeta(err: unknown, extra?: Record<string, unknown>): Record<string, unknown> {
  if (err instanceof Error) {
    return {
      ...extra,
      error: err.message,
      stack: err.stack ? err.stack.split("\n").slice(0, 8).join("\n") : undefined,
      ...((err as { code?: unknown }).code !== undefined ? { code: (err as { code?: unknown }).code } : {}),
    };
  }
  return { ...extra, error: String(err) };
}

function formatMeta(meta: unknown): string {
  if (meta === undefined || meta === null) return "";
  try {
    const json = JSON.stringify(meta);
    return json.length > 600 ? `${json.slice(0, 600)}…` : json;
  } catch {
    return String(meta);
  }
}

async function rotateIfNeeded(filePath: string) {
  try {
    const st = await fs.promises.stat(filePath);
    if (st.size < MAX_LOG_FILE_BYTES) return;
    for (let i = MAX_ROTATED_FILES - 1; i >= 1; i--) {
      const src = `${filePath}.${i}`;
      const dst = `${filePath}.${i + 1}`;
      await fs.promises.rename(src, dst).catch(() => {});
    }
    await fs.promises.rename(filePath, `${filePath}.1`).catch(() => {});
  } catch {
    // file may not exist yet
  }
}

function appendToFile(line: string) {
  if (!logDir || process.env.LOG_TO_FILE === "0") return;
  const dir = logDir;
  const filePath = path.join(dir, "channelcue.log");
  fileQueue = fileQueue
    .then(async () => {
      if (!dirReady) {
        await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
        dirReady = true;
      }
      if (++writesSinceRotateCheck >= 50) {
        writesSinceRotateCheck = 0;
        await rotateIfNeeded(filePath);
      }
      await fs.promises.appendFile(filePath, `${line}\n`, "utf8");
    })
    .catch(() => {});
}

export function writeLog(level: LogLevel, message: string, meta: unknown = null, scope?: string): LogEntry | null {
  const norm = normalizeLevel(level);
  if (LEVEL_ORDER[norm] < LEVEL_ORDER[currentLevel]) return null;

  const redactedMeta = meta !== undefined && meta !== null ? redact(meta) : undefined;
  let repeated = 0;
  if (norm === "warn" || norm === "error") {
    const { error = "", ref = "" } = (redactedMeta ?? {}) as { error?: unknown; ref?: unknown };
    // `ref` là mã việc: cùng lỗi ở hai bài khác nhau phải ghi cả hai.
    const n = repeatCount(`${norm}|${scope || ""}|${message}|${String(error)}|${String(ref)}`);
    if (n === null) return null;
    repeated = n;
  }

  const entry: LogEntry = {
    id: id("log"),
    at: nowIso(),
    level: norm,
    ...(scope ? { scope } : {}),
    message: sanitizeUrl(String(message)) + (repeated ? ` (đã lặp ${repeated} lần)` : ""),
    ...(redactedMeta !== undefined ? { meta: redactedMeta } : {}),
  };

  const scopeTag = scope ? ` [${scope}]` : "";
  const metaText = formatMeta(redactedMeta);
  const line = `[${entry.at}] [${norm.toUpperCase()}]${scopeTag} ${entry.message}${metaText ? ` ${metaText}` : ""}`;

  if (norm === "error") console.error(line);
  else if (norm === "warn") console.warn(line);
  else if (norm === "debug") console.debug(line);
  else console.log(line);

  appendToFile(line);

  try {
    logSink?.(entry);
  } catch {
    // never let DB sink failures break callers
  }

  return entry;
}

interface ScopedLogger {
  debug: (message: string, meta?: unknown) => LogEntry | null;
  info: (message: string, meta?: unknown) => LogEntry | null;
  warn: (message: string, meta?: unknown) => LogEntry | null;
  error: (message: string, meta?: unknown) => LogEntry | null;
}

export function createLogger(scope: string): ScopedLogger {
  return {
    debug: (message, meta = null) => writeLog("debug", message, meta, scope),
    info: (message, meta = null) => writeLog("info", message, meta, scope),
    warn: (message, meta = null) => writeLog("warn", message, meta, scope),
    error: (message, meta = null) => writeLog("error", message, meta, scope),
  };
}
