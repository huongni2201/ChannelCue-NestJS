import fs from 'node:fs';
import path from 'node:path';
import { query, tx } from './db.js';

const DEFAULT_DIR = path.resolve(import.meta.dirname, '../../../backend/migrations');

// Bản 1.x đặt tên bảng/cột/khóa bằng tiếng Việt; 084c4c8 sửa thẳng migration đã chạy và không có bước chuyển đổi.
export const OLD_SCHEMA_SQL = "SELECT 1 FROM pragma_table_info('erp') WHERE name='kho'";
export const OLD_SCHEMA_MESSAGE = 'Dữ liệu này của bản ChannelCue cũ (1.x), bản 2.0 không đọc được. Dữ liệu chưa bị thay đổi: cài lại bản 1.x để dùng tiếp, hoặc đổi tên thư mục dữ liệu để bắt đầu mới.';

/** Từ chối database của bản mới hơn hoặc bản 1.x; sắp đổi schema của database đã có thì chụp lại một bản trước. */
async function guardVersion(known: number[]) {
  const done = (await query<{ version: number }>('SELECT version FROM schema_migrations')).rows.map((r) => r.version);
  if (!done.length) return;
  const current = Math.max(...done);
  if ((await query(OLD_SCHEMA_SQL)).rows.length) throw new Error(OLD_SCHEMA_MESSAGE);
  if (current > Math.max(0, ...known)) throw new Error(`Database đã được một bản ChannelCue mới hơn nâng cấp (schema ${current}). Cài lại bản mới nhất, hoặc khôi phục bản sao lưu cũ.`);
  if (known.every((version) => done.includes(version))) return;
  const file = String((await query("SELECT file FROM pragma_database_list WHERE name='main'")).rows[0]?.file || '');
  if (!file) return;
  // shortcut: mỗi lần nâng cấp để lại một bản cạnh database, không tự dọn; dọn khi dung lượng thành vấn đề.
  const snapshot = `${file}.before-migration-v${current}`;
  fs.rmSync(snapshot, { force: true });
  await query('VACUUM INTO $1', [snapshot]);
}

/** Chạy các file `NNN-ten.sql` chưa áp dụng, theo thứ tự số. Trả tên các file vừa chạy. */
export async function runMigrations(dir: string = DEFAULT_DIR): Promise<string[]> {
  const files = fs.readdirSync(dir).filter((f) => /^\d+-.*\.sql$/.test(f)).sort();
  await query("CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, name text NOT NULL, applied_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))");
  await guardVersion(files.map((f) => Number.parseInt(f, 10)));
  return tx(async (c) => {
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
