import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { createLogger } from './logger.js';

const dbLog = createLogger('db');

type Row = Record<string, any>;
export interface QueryResult<R = Row> { rows: R[]; rowCount: number }
export interface Client { query<R = Row>(text: string, params?: unknown[]): Promise<QueryResult<R>> }

// Chạy từ dist/backend/infrastructure → ba cấp lên là thư mục gốc của repo (cùng công thức với store.ts, tránh import vòng).
const DATA = process.env.REVID_DATA_DIR ? path.resolve(process.env.REVID_DATA_DIR) : path.resolve(import.meta.dirname, '../../../data');
export const defaultDbFile = () => process.env.CHANNELCUE_DB || path.join(DATA, 'channelcue.db');

let conn: DatabaseSync | undefined;
let openedFile: string | undefined;
/** Thư mục của DB đang mở (chưa mở hoặc `:memory:` thì của DB mặc định). */
export const dbDir = () => path.dirname(openedFile && openedFile !== ':memory:' ? openedFile : defaultDbFile());
const stmts = new Map<string, StatementSync>();
// Việc nền (setImmediate, promise không chờ) thừa kế ngữ cảnh này kể cả sau COMMIT, nên phải ghi giao dịch còn mở hay không.
const inTx = new AsyncLocalStorage<{ open: boolean }>();
let txActive = false;
let waiters: (() => void)[] = [];
const wait = () => new Promise<void>((resolve) => waiters.push(resolve));

/** Cú pháp Postgres còn sót trong câu SQL → SQLite: `$1` → `?1`, bỏ `::kiểu`. Các khác biệt khác đã viết lại tay trong từng câu. */
const CAST = /::\s*(?:text|int|integer|bigint|numeric|date|timestamptz|timestamp|jsonb|json|boolean|float8|real)(?:\s*\[\])?/gi;
const translate = (sql: string) => sql.replace(CAST, '').replace(/\$(\d+)/g, '?$1');

/** node:sqlite gắn số JS thành REAL; số nguyên phải là BigInt để vào cột INTEGER/TEXT đúng dạng. Object/mảng → JSON như pg. */
function bind(v: unknown): any {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1n : 0n;
  if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v) : v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && !(v instanceof Uint8Array)) return JSON.stringify(v);
  return v;
}

function run<R>(text: string, params: unknown[] = []): QueryResult<R> {
  if (!conn) throw new Error('SQLite chưa được khởi tạo (initDb).');
  if (!params.length && /;\s*\S/.test(text.trim())) { conn.exec(translate(text)); return { rows: [], rowCount: 0 }; }
  const sql = translate(text);
  let stmt = stmts.get(sql);
  if (!stmt) { stmt = conn.prepare(sql); stmts.set(sql, stmt); }
  const args = params.map(bind);
  if (stmt.columns().length) { const rows = stmt.all(...args) as R[]; return { rows, rowCount: rows.length }; }
  return { rows: [], rowCount: Number(stmt.run(...args).changes) };
}

/**
 * Mở file SQLite duy nhất của app (`:memory:` cho thử nhanh). `locking_mode=EXCLUSIVE` thay cho khóa advisory của Postgres:
 * tiến trình ChannelCue thứ hai trên cùng file sẽ bị từ chối.
 */
export async function initDb({ file = defaultDbFile() }: { file?: string } = {}) {
  if (conn) return;
  if (!file) throw new Error('Thiếu đường dẫn file SQLite.');
  if (file !== ':memory:' && fs.existsSync(file + '.maintenance')) throw new Error('Đang sao lưu hoặc khôi phục dữ liệu.');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 3000; PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON');
    db.exec('SELECT count(*) FROM sqlite_master'); // chạm file để giữ khóa độc quyền ngay
  } catch (err) {
    db.close();
    if (/locked|busy/i.test(String((err as Error).message))) throw new Error('Đã có tiến trình ChannelCue hoạt động trên database này.');
    throw err;
  }
  db.function('now', () => new Date().toISOString());
  db.function('now_plus', (ms) => new Date(Date.now() + Number(ms)).toISOString());
  db.function('fold', (s: unknown) => (s == null ? null : String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()));
  conn = db;
  openedFile = file;
  dbLog.debug('Đã mở SQLite', { file });
}

const client: Client = { query: async (text, params) => run(text, params) };

/** Câu lệnh ngoài giao dịch chờ giao dịch đang mở xong, để không chui vào giữa nó (chỉ có một kết nối). */
export async function query<R = Row>(text: string, params?: unknown[]): Promise<QueryResult<R>> {
  while (txActive && !inTx.getStore()?.open) await wait();
  return run<R>(text, params);
}

/** Giao dịch tuần tự: mỗi lúc một cái; lồng nhau thì dùng chung giao dịch ngoài. */
export async function tx<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  if (inTx.getStore()?.open) return fn(client);
  while (txActive) await wait();
  txActive = true;
  const scope = { open: true };
  try {
    run('BEGIN IMMEDIATE');
    try {
      const out = await inTx.run(scope, () => fn(client));
      run('COMMIT');
      return out;
    } catch (err) {
      try { run('ROLLBACK'); } catch { /* giao dịch đã tự hủy */ }
      throw err;
    }
  } finally {
    scope.open = false;
    txActive = false;
    const w = waiters; waiters = [];
    for (const resolve of w) resolve();
  }
}

export async function closeDb() {
  const db = conn;
  conn = undefined;
  stmts.clear();
  db?.close();
}
