import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import pg, { type Pool, type PoolClient } from 'pg';

// The existing schedulers mutate a shared in-memory model. One session owns it.
let writer: PoolClient;
let pool: Pool;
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

let committed = new Map<string, string>();
function snapshot(db: State) {
  const rows = new Map<string, string>();
  for (const [section, value] of Object.entries(db)) {
    if (value === undefined) continue;
    function add(slot: number, payload: unknown) {
      rows.set(JSON.stringify([section, slot]), JSON.stringify(payload));
    }
    if (Array.isArray(value)) {
      add(-1, { array: true });
      value.forEach((entry, index) => add(index, entry ?? null));
    } else {
      add(-1, { value });
    }
  }
  return rows;
}

async function writeChanges(rows: Map<string, string>) {
  let batch: { section: string; slot: number; encoded: string }[] = [];
  let bytes = 0;
  async function upsertBatch() {
    await writer.query(`
      INSERT INTO cc_state(section,slot,payload)
      SELECT section,slot,encoded::jsonb FROM jsonb_to_recordset($1) AS r(section text,slot integer,encoded text)
      ON CONFLICT(section,slot) DO UPDATE SET payload=EXCLUDED.payload
    `, [JSON.stringify(batch)]);
    batch = [];
    bytes = 0;
  }
  for (const [key, payload] of rows) {
    if (committed.get(key) === payload) continue;
    const [section, slot] = JSON.parse(key);
    batch.push({ section, slot, encoded: payload });
    bytes += Buffer.byteLength(payload);
    if (batch.length >= 500 || bytes >= 1024 * 1024) await upsertBatch();
  }
  if (batch.length) await upsertBatch();
  for (const key of committed.keys()) {
    if (!rows.has(key)) await writer.query('DELETE FROM cc_state WHERE section=$1 AND slot=$2', JSON.parse(key));
  }
}

export async function persist(db: State) {
  const next = snapshot(db);
  await writer.query('BEGIN');
  try {
    await writeChanges(next);
    await writer.query('COMMIT');
    committed = next;
  } catch (err) {
    await writer.query('ROLLBACK');
    throw err;
  }
}

export async function openStore(dir: string, initial: State) {
  if (!process.env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL cho PostgreSQL.');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  writer = await pool.connect();
  writer.on('error', () => { console.error('Mất kết nối PostgreSQL giữ khóa scheduler.'); process.exit(1); });
  const lock = await writer.query('SELECT pg_try_advisory_lock(13478, 8788) AS acquired');
  if (!lock.rows[0].acquired) throw new Error('Đã có tiến trình ChannelCue hoạt động trên database này.');
  await writer.query('BEGIN');
  try {
    await writer.query(`
      CREATE TABLE IF NOT EXISTS cc_state(section text NOT NULL, slot integer NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(section,slot));
      CREATE TABLE IF NOT EXISTS cc_runs(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, payload jsonb NOT NULL);
      CREATE INDEX IF NOT EXISTS cc_runs_account ON cc_runs((payload->>'accountId'),seq DESC)
    `);
    const { rows } = await writer.query<StateRow>('SELECT section,slot,payload FROM cc_state ORDER BY section,slot');
    let state: State = Object.create(null);
    if (rows.length) {
      for (const { section, slot, payload } of rows) {
        if (slot === -1) {
          const header = payload as { array?: boolean; value?: unknown };
          state[section] = header.array ? [] : header.value;
        } else {
          (state[section] as unknown[])[slot] = payload;
        }
      }
    } else {
      const legacy = path.join(dir, 'db.json');
      state = fs.existsSync(legacy) ? JSON.parse(fs.readFileSync(legacy, 'utf8')) : initial;
      if (!state || Array.isArray(state) || typeof state !== 'object' || !Array.isArray(state.accounts)) throw new Error('Dữ liệu Social cũ không hợp lệ');
      await writeChanges(snapshot(state));
      const history = path.join(dir, 'runs.jsonl');
      if (fs.existsSync(history)) {
        const lines = createInterface({ input: fs.createReadStream(history), crlfDelay: Infinity });
        for await (const line of lines) {
          if (line.trim()) await writer.query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify(JSON.parse(line))]);
        }
      }
    }
    await writer.query('COMMIT');
    committed = snapshot(state);
    return state;
  } catch (err) {
    await writer.query('ROLLBACK');
    throw err;
  }
}

export async function closeStore() {
  if (writer) writer.release(true);
  if (pool) await pool.end();
}

export async function appendRun(record: object) {
  await pool.query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify(record)]);
}

export async function tailRuns({ limit = 50, accountId, ok }: RunFilters = {}) {
  const count = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 50;
  const params: (number | string)[] = [count];
  const clauses = [];
  if (accountId) { params.push(accountId); clauses.push("payload->>'accountId' = $2"); }
  if (ok !== undefined) { params.push(String(ok)); clauses.push("payload->>'ok' = $" + params.length); }
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  const { rows } = await pool.query('SELECT payload FROM cc_runs' + where + ' ORDER BY seq DESC LIMIT $1', params);
  return rows.map(row => row.payload);
}
