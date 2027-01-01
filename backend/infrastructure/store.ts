import fs from "node:fs";
import path from "node:path";
import { openStore, persist } from "./state-store.js";
import { nowIso, id } from "./util.js";
import { getLogLevel, setLogDir, setLogLevel, setLogSink, writeLog, type LogEntry, type LogLevel } from "./logger.js";

// Chạy từ dist/backend/infrastructure → ba cấp lên là thư mục gốc của repo.
export const ROOT = path.resolve(import.meta.dirname, "../../..");
/** Mã nguồn backend: server.ts, app.module.ts, infrastructure/, modules/, migrations/, ops/. */
export const BACKEND_DIR = path.join(ROOT, "backend");
/** Giao diện đã build (index.html) và tài nguyên tĩnh; do frontend/ tạo ra, backend chỉ đọc. */
export const FRONTEND_BUILD = path.join(ROOT, "frontend", "build");
// Cho phép test chạy trên thư mục dữ liệu tạm (REVID_DATA_DIR) để không bao giờ
// ghi vào data/db.json thật. Không đặt biến này thì hành vi y như cũ.
export const DATA_DIR = process.env.REVID_DATA_DIR
  ? path.resolve(process.env.REVID_DATA_DIR)
  : path.join(ROOT, "data");

/** Trạng thái Social lưu trong SQLite. Các mảng là dữ liệu thô nhiều dạng nên để `any`; thêm khoá mới không cần sửa kiểu. */
interface State {
  version: number;
  createdAt: string;
  settings: Record<string, any>;
  accounts: any[];
  jobs: any[];
  logs: any[];
  customOps: any[];
  [collection: string]: any;
}

const EMPTY = (): State => ({
  version: 1,
  createdAt: nowIso(),
  settings: {
    runDelayMs: 1500,
    requestTimeoutMs: 30000,
    maxLogs: 500,
    logLevel: "info",
    bind: "127.0.0.1",
    port: 8788,
  },
  accounts: [],
  jobs: [],
  logs: [],
  customOps: [],
});

let db: State | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;

export async function initializeStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (!process.env.LOG_DIR) setLogDir(path.join(DATA_DIR, "logs"));
  const initial = EMPTY();
  const stored = await openStore(initial);
  const loaded = stored as Partial<State>;
  db = { ...initial, ...loaded, settings: { ...initial.settings, ...loaded.settings } };
  if (!process.env.LOG_LEVEL && !process.env.DEBUG && db.settings?.logLevel) {
    setLogLevel(db.settings.logLevel);
  } else if (db.settings) {
    db.settings.logLevel = getLogLevel();
  }
  setLogSink(appendDbLog);
  healOrphans();
}

/** false chỉ khi một module chạy lẻ, chưa qua `initializeStore` (server.ts nạp kho trước mọi module). */
export const storeReady = (): boolean => !!db;

export function loadDb(): State {
  if (!db) throw new Error("SQLite chưa sẵn sàng.");
  return db;
}

/** Mã người dùng thật trên nền tảng, lấy từ cookie; rỗng nếu không biết. */
export const accountIdentity = (a: any): string => String(a?.cookies?.c_user || a?.cookies?.ds_user_id || a?.cookies?.uid_tt || "");

/** Xoá rồi thêm lại đúng tài khoản đó → id mới, chiến dịch/hộp thư còn trỏ id cũ: nối sang id mới.
 *  Khác mã người dùng thì KHÔNG nối, kẻo bài của nick này bị đăng bằng nick khác. */
const LINKED = ["campaigns", "posts", "engagements", "inbox", "inboxState", "actionLog"];

// Đi từng chuỗi (và tên khoá) thay vì JSON.stringify cả mảng: bài kèm ảnh/video lớn vượt giới hạn độ dài chuỗi của Node.
function mapStrings(v: unknown, fn: (s: string) => string): unknown {
  if (typeof v === "string") return v.startsWith("data:") ? v : fn(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [fn(k), mapStrings(x, fn)]));
  return v;
}

export function healOrphans() {
  if (!db) return 0;
  let fixed = 0;
  for (const [old, was] of Object.entries<{ platform: string; identity: string }>(db.removedAccounts || {})) {
    const same: any = db.accounts.find((a: any) => a.platform === was.platform && accountIdentity(a) === was.identity);
    if (!same) continue;
    for (const k of LINKED) if (db[k] != null) db[k] = mapStrings(db[k], (s) => s.split(old).join(same.id));
    delete db.removedAccounts[old];
    (db.logs ||= []).push({ id: id("log"), at: nowIso(), level: "info", message: `Đã nối dữ liệu của tài khoản cũ sang ${same.label || same.id}` });
    fixed++;
  }
  if (fixed) saveDb();
  return fixed;
}

let revision = 0;
let saved = 0;
let pending: Promise<void> | null | undefined;
// Các section đã đổi kể từ lần ghi trước; null = không rõ (ghi cả DB). Mỗi lần ghi phải JSON.stringify
// mọi section được xét, nên log() (gọi rất nhiều, chỉ đổi "logs") khai báo section để khỏi chụp cả DB.
let dirty: Set<string> | null = null;
let lastFull = 0;
const FULL_EVERY_MS = 30_000; // lưới an toàn: chỗ nào quên saveDb() vẫn được ghi trong vòng chừng này
const SAVE_DELAY_MS = 120;
const MAX_RETRY_MS = 30_000;
let failures = 0; // số lần ghi lỗi liên tiếp: khoảng chờ nhân đôi để đĩa đầy không thành vòng lặp nóng

/** true khi lần ghi state gần nhất lỗi: dữ liệu mới chỉ còn trong bộ nhớ. */
export const saveFailing = () => failures > 0;

export function saveDb(...sections: string[]) {
  revision++;
  if (!sections.length) dirty = null;
  else if (dirty) for (const s of sections) dirty.add(s);
  if (!writeTimer) writeTimer = setTimeout(() => {
    writeTimer = null;
    flushDb().catch(err => {
      console.error("[store] SQLite:", err.message);
      saveDb();
    });
  }, Math.min(MAX_RETRY_MS, SAVE_DELAY_MS * 2 ** failures));
}

export async function flushDb() {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  while (saved < revision) {
    if (!pending) {
      const target = revision;
      const full = !dirty || Date.now() - lastFull > FULL_EVERY_MS;
      const scope = full || !dirty ? undefined : [...dirty];
      dirty = new Set();
      pending = persist(loadDb(), scope)
        .then(() => { saved = target; failures = 0; if (full) lastFull = Date.now(); })
        .catch((err) => { dirty = null; failures++; throw err; })
        .finally(() => { pending = null; });
    }
    await pending;
  }
}

export async function saveDbNow() {
  saveDb(); // đánh dấu cả DB đã đổi
  await flushDb();
}

export function getDb() {
  return loadDb();
}

/* ------------------------------- logging -------------------------------- */

const LOG_SLACK = 100;

function appendDbLog(entry: LogEntry) {
  if (!db) return;
  (db.logs ||= []).push(entry);
  // Mảng lưu theo vị trí: cắt đầu mảng làm lệch MỌI dòng phía sau → ghi lại cả maxLogs dòng. Cắt theo lô
  // (dư tối đa LOG_SLACK dòng) để chi phí đó chỉ xảy ra mỗi LOG_SLACK lần log, không phải mỗi lần.
  const maxLogs = db.settings?.maxLogs || 500;
  if (db.logs.length > maxLogs + LOG_SLACK) db.logs.splice(0, db.logs.length - maxLogs);
  saveDb("logs");
}

export function log(level: LogLevel | string, message: string, meta: unknown = null, scope?: string) {
  return writeLog(level as LogLevel, message, meta, scope);
}

export function tailLogs(limit = 100) {
  const d = loadDb();
  return d.logs.slice(-Math.min(limit, d.settings.maxLogs)).reverse();
}