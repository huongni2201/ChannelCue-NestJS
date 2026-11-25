import pg from 'pg';
import { createLogger, errorMeta } from './logger.js';

const dbLog = createLogger('db');
let pool: pg.Pool | undefined;

/** Mở pool duy nhất của app. Có `schema` thì mọi kết nối dùng `search_path` đó (dùng cho test). */
export async function initDb({ url = process.env.DATABASE_URL, schema }: { url?: string; schema?: string } = {}) {
  if (pool) return;
  if (!url) throw new Error('Thiếu DATABASE_URL cho PostgreSQL.');
  if (schema) {
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`Tên schema không hợp lệ: ${schema}`);
    const boot = new pg.Pool({ connectionString: url, max: 1 });
    try { await boot.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`); } finally { await boot.end(); }
  }
  pool = new pg.Pool({ connectionString: url, max: 10, ...(schema ? { options: `-c search_path=${schema}` } : {}) });
  pool.on('error', (err) => {
    dbLog.error('PostgreSQL pool error', errorMeta(err));
  });
  dbLog.debug('Đã khởi tạo PostgreSQL pool', { schema: schema || 'public', max: 10 });
}

export function getPool(): pg.Pool {
  if (!pool) throw new Error('PostgreSQL chưa được khởi tạo (initDb).');
  return pool;
}

export function query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]) {
  return getPool().query<R>(text, params);
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  const p = pool;
  pool = undefined;
  if (p) await p.end();
}
