import { query, tx } from './db.js';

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

function sectionRows(value: unknown) {
  const rows = new Map<number, string>();
  if (Array.isArray(value)) {
    rows.set(-1, JSON.stringify({ array: true }));
    value.forEach((entry, index) => rows.set(index, JSON.stringify(entry ?? null)));
  } else {
    rows.set(-1, JSON.stringify({ value }));
  }
  return rows;
}

/** Chụp các section trong `scope` (mặc định: tất cả); section vắng mặt trong db thì không có trong kết quả. */
function snapshot(db: State, scope: Iterable<string> = Object.keys(db)): Rows {
  const rows: Rows = new Map();
  for (const section of scope) if (db[section] !== undefined) rows.set(section, sectionRows(db[section]));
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

export async function openStore(initial: State) {
  return tx(async (c) => {
    await c.query(`
      CREATE TABLE IF NOT EXISTS cc_state(section text NOT NULL, slot integer NOT NULL, payload text NOT NULL, PRIMARY KEY(section,slot));
      CREATE TABLE IF NOT EXISTS cc_runs(seq integer PRIMARY KEY AUTOINCREMENT, payload text NOT NULL);
      CREATE INDEX IF NOT EXISTS cc_runs_account ON cc_runs(json_extract(payload,'$.accountId'), seq DESC)
    `);
    const { rows } = await c.query<StateRow>('SELECT section,slot,payload FROM cc_state ORDER BY section,slot');
    let state: State = Object.create(null);
    if (rows.length) {
      for (const { section, slot, payload } of rows) {
        const value = JSON.parse(payload as string);
        if (slot === -1) {
          const header = value as { array?: boolean; value?: unknown };
          state[section] = header.array ? [] : header.value;
        } else {
          (state[section] as unknown[])[slot] = value;
        }
      }
    } else {
      state = initial;
      const rows = snapshot(state);
      await writeChanges(rows, rows.keys());
    }
    committed = snapshot(state);
    return state;
  });
}

/** Kết nối do db.ts giữ; không có gì riêng của store phải đóng. */
export async function closeStore() {}

export async function appendRun(record: object) {
  await query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify(record)]);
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
