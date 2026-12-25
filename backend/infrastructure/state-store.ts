import { query, tx } from './db.js';
import { seal, unseal } from './secret-box.js';
import { sanitizeUrl } from './logger.js';

// The existing schedulers mutate a shared in-memory model; initDb's exclusive SQLite lock keeps a second process out.
type State = Record<string, unknown>;

interface StateRow {
  section: string;
  slot: number;
  payload: unknown;
}

interface RunFilters {
  limit?: number;
  accountId?: string;
  ok?: boolean;
}

/** section → (slot → payload JSON) đã nằm trong cc_state. */
type Rows = Map<string, Map<number, string>>;
let committed: Rows = new Map();

// Cookie tài khoản chỉ ở dạng rõ trong bộ nhớ; xuống DB là `sealedCookies`. Làm ở đây nên không nơi gọi nào phải biết.
type Account = { cookies?: Record<string, string>; sealedCookies?: string; status?: string; statusText?: string };

function sealAccount(account: Account | null) {
  // Không có cookie rõ: giữ nguyên, kể cả bản mã chưa mở được (đừng ghi đè mất).
  if (!account?.cookies || !Object.keys(account.cookies).length) return account;
  const { cookies, sealedCookies: _old, ...rest } = account;
  return { ...rest, cookies: {}, sealedCookies: seal(JSON.stringify(cookies)) };
}

function openAccount(account: Account | null) {
  if (!account?.sealedCookies) return account;
  const plain = unseal(account.sealedCookies);
  if (plain === null) return { ...account, cookies: {}, status: 'expired', statusText: 'Cookie được mã hoá trên máy khác. Hãy dán lại cookie.' };
  const { sealedCookies: _sealed, ...rest } = account;
  return { ...rest, cookies: JSON.parse(plain) };
}

function sectionRows(value: unknown, section: string) {
  const rows = new Map<number, string>();
  if (Array.isArray(value)) {
    rows.set(-1, JSON.stringify({ array: true }));
    value.forEach((entry, index) => rows.set(index, JSON.stringify((section === 'accounts' ? sealAccount(entry) : entry) ?? null)));
  } else {
    rows.set(-1, JSON.stringify({ value }));
  }
  return rows;
}

/** Chụp các section trong `scope` (mặc định: tất cả); section vắng mặt trong db thì không có trong kết quả. */
function snapshot(db: State, scope: Iterable<string> = Object.keys(db)): Rows {
  const rows: Rows = new Map();
  for (const section of scope) if (db[section] !== undefined) rows.set(section, sectionRows(db[section], section));
  return rows;
}

async function writeChanges(next: Rows, scope: Iterable<string>) {
  const writer = { query };
  let batch: { section: string; slot: number; encoded: string }[] = [];
  let bytes = 0;
  async function upsertBatch() {
    await writer.query(`
      INSERT INTO cc_state(section,slot,payload)
      SELECT value->>'section', value->>'slot', value->>'encoded' FROM json_each($1) WHERE true
      ON CONFLICT(section,slot) DO UPDATE SET payload=excluded.payload
    `, [JSON.stringify(batch)]);
    batch = [];
    bytes = 0;
  }
  const gone: [string, number][] = [];
  for (const section of scope) {
    const before = committed.get(section);
    const after = next.get(section);
    for (const [slot, payload] of after ?? []) {
      if (before?.get(slot) === payload) continue;
      batch.push({ section, slot, encoded: payload });
      bytes += Buffer.byteLength(payload);
      if (batch.length >= 500 || bytes >= 1024 * 1024) await upsertBatch();
    }
    for (const slot of before?.keys() ?? []) if (!after?.has(slot)) gone.push([section, slot]);
  }
  if (batch.length) await upsertBatch();
  // Một câu DELETE cho mọi dòng đã biến mất (trước đây mỗi dòng một câu).
  if (gone.length) {
    await writer.query(
      "DELETE FROM cc_state WHERE (section, slot) IN (SELECT value->>'section', value->>'slot' FROM json_each($1))",
      [JSON.stringify(gone.map(([section, slot]) => ({ section, slot })))]);
  }
}

/** Ghi những chỗ khác `committed`. `sections` = chỉ xét các section này (đã biết là có thay đổi); bỏ trống = xét tất cả. */
export async function persist(db: State, sections?: Iterable<string>) {
  const scope = sections ? new Set(sections) : new Set([...Object.keys(db), ...committed.keys()]);
  const next = snapshot(db, scope);
  await tx(() => writeChanges(next, scope));
  for (const section of scope) {
    const rows = next.get(section);
    if (rows) committed.set(section, rows); else committed.delete(section);
  }
}

// Lịch sử chạy bản cũ giữ header chứa cookie/token.
const SECRET_HEADERS = ['$.request.headers.cookie', '$.request.headers.authorization', '$.request.headers."proxy-authorization"', '$.response.headers."set-cookie"'];

export async function openStore(initial: State) {
  let leftPlaintext = false;
  const state = await tx(async (c) => {
    await c.query(`
      CREATE TABLE IF NOT EXISTS cc_state(section text NOT NULL, slot integer NOT NULL, payload text NOT NULL, PRIMARY KEY(section,slot));
      CREATE TABLE IF NOT EXISTS cc_runs(seq integer PRIMARY KEY AUTOINCREMENT, payload text NOT NULL);
      CREATE INDEX IF NOT EXISTS cc_runs_account ON cc_runs(json_extract(payload,'$.accountId'), seq DESC)
    `);
    const found = SECRET_HEADERS.map((p) => `coalesce(json_extract(payload,'${p}'),'***') <> '***'`).join(' OR ');
    const scrubbed = await c.query(`UPDATE cc_runs SET payload=json_remove(payload,${SECRET_HEADERS.map((p) => `'${p}'`).join(',')}) WHERE ${found}`);
    leftPlaintext = scrubbed.rowCount > 0;
    // Và token Graph nằm trên URL đã lưu.
    const leaked = await c.query<{ seq: number; payload: string }>("SELECT seq,payload FROM cc_runs WHERE payload LIKE '%access_token=%'");
    for (const { seq, payload } of leaked.rows) {
      const clean = sanitizeUrl(payload);
      if (clean === payload) continue;
      await c.query('UPDATE cc_runs SET payload=$2 WHERE seq=$1', [seq, clean]);
      leftPlaintext = true;
    }
    const { rows } = await c.query<StateRow>('SELECT section,slot,payload FROM cc_state ORDER BY section,slot');
    let state: State = Object.create(null);
    if (!rows.length) {
      state = initial;
      const fresh = snapshot(state);
      committed = new Map();
      await writeChanges(fresh, fresh.keys());
      committed = fresh;
      return state;
    }
    const stored: Rows = new Map();
    for (const { section, slot, payload } of rows) {
      if (!stored.has(section)) stored.set(section, new Map());
      stored.get(section)!.set(slot, payload as string);
      const value = JSON.parse(payload as string);
      if (slot === -1) {
        const header = value as { array?: boolean; value?: unknown };
        state[section] = header.array ? [] : header.value;
      } else {
        if (section === 'accounts' && Object.keys(value?.cookies || {}).length) leftPlaintext = true;
        (state[section] as unknown[])[slot] = section === 'accounts' ? openAccount(value) : value;
      }
    }
    // So với đúng những gì đang nằm trên đĩa, để cookie còn dạng chữ thường được ghi đè bằng bản mã.
    committed = stored;
    const next = snapshot(state, ['accounts']);
    await writeChanges(next, ['accounts']);
    committed = snapshot(state);
    return state;
  });
  // Xoá dòng cũ còn nằm trong trang trống và WAL.
  if (leftPlaintext) {
    await query('VACUUM');
    await query('PRAGMA wal_checkpoint(TRUNCATE)');
  }
  return state;
}

/** Kết nối do db.ts giữ; không có gì riêng của store phải đóng. */
export async function closeStore() {}

const RUN_KEEP_MS = 30 * 86400e3;   // mỗi dòng tới 50.000 ký tự: không dọn thì DB phình mãi
let runsPrunedAt = 0;

export async function appendRun(record: object) {
  await query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify(record)]);
  if (Date.now() - runsPrunedAt < 86400e3) return;
  runsPrunedAt = Date.now();
  await query("DELETE FROM cc_runs WHERE json_extract(payload,'$.at') < $1", [new Date(Date.now() - RUN_KEEP_MS).toISOString()]);
}

export async function tailRuns({ limit = 50, accountId, ok }: RunFilters = {}) {
  const count = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 50;
  const params: (number | string | boolean)[] = [count];
  const clauses: string[] = [];
  if (accountId) { params.push(accountId); clauses.push("json_extract(payload,'$.accountId') = $2"); }
  if (ok !== undefined) { params.push(ok); clauses.push("json_extract(payload,'$.ok') = $" + params.length); }
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  const { rows } = await query('SELECT payload FROM cc_runs' + where + ' ORDER BY seq DESC LIMIT $1', params);
  return rows.map(row => JSON.parse(row.payload));
}
