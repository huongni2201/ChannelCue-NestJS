import fs from 'node:fs';
import path from 'node:path';
import { tx } from './db.js';

const DEFAULT_DIR = path.resolve(import.meta.dirname, '../../../../backend/migrations');

/** Chạy các file `NNN-ten.sql` chưa áp dụng, theo thứ tự số. Trả tên các file vừa chạy. */
export async function runMigrations(dir: string = DEFAULT_DIR): Promise<string[]> {
  const files = fs.readdirSync(dir).filter((f) => /^\d+-.*\.sql$/.test(f)).sort();
  return tx(async (c) => {
    // Khóa trước khi tạo bảng để hai tiến trình khởi động cùng lúc không đua nhau.
    await c.query('SELECT pg_advisory_xact_lock(13478, 1)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query<{ version: number }>('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
    const applied: string[] = [];
    for (const name of files) {
      const version = Number.parseInt(name, 10);
      if (done.has(version)) continue;
      await c.query(fs.readFileSync(path.join(dir, name), 'utf8'));
      await c.query('INSERT INTO schema_migrations(version, name) VALUES($1, $2)', [version, name]);
      applied.push(name);
    }
    return applied;
  });
}
