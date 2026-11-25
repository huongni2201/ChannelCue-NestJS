import { randomBytes } from 'node:crypto';
import type { TestContext } from 'node:test';
import { initDb, closeDb, query } from '../../dist/backend/infrastructure/db.js';
import { runMigrations } from '../../dist/backend/infrastructure/migrate.js';

export const HAS_DB = Boolean(process.env.TEST_DATABASE_URL);

/** Chạy `fn` trên một schema riêng `t_<hex>`; tự xoá schema sau khi xong. Thiếu TEST_DATABASE_URL thì skip. */
export function withTestDb(fn: (schema: string) => Promise<void>, { migrate = true } = {}) {
  return async (t: TestContext) => {
    if (!HAS_DB) return t.skip('thiếu TEST_DATABASE_URL');
    const schema = `t_${randomBytes(6).toString('hex')}`;
    await initDb({ url: process.env.TEST_DATABASE_URL, schema });
    try {
      if (migrate) await runMigrations();
      await fn(schema);
    } finally {
      await query(`DROP SCHEMA "${schema}" CASCADE`);
      await closeDb();
    }
  };
}

/** Chạy `fn` với DATABASE_URL trỏ vào schema test (cho code của backend/ tự mở pool riêng). */
export async function voiSchema<T>(schema: string, fn: () => Promise<T>): Promise<T> {
  const base = process.env.TEST_DATABASE_URL!;
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `${base}${base.includes('?') ? '&' : '?'}options=-c%20search_path%3D${schema}`;
  try { return await fn(); } finally { if (saved === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved; }
}
