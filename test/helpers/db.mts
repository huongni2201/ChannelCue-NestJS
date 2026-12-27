import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../dist/backend/modules/chat-hub/database.mjs';
import type { TestContext } from 'node:test';
import { initDb, closeDb } from '../../dist/backend/infrastructure/db.js';
import { runMigrations } from '../../dist/backend/infrastructure/migrate.js';

/** Chạy `fn` trên một file SQLite tạm riêng (đã migrate); xoá cả thư mục tạm sau khi xong. `file` = đường dẫn DB. */
export function withTestDb(fn: (file: string) => Promise<void>, { migrate = true } = {}) {
  return async (_t?: TestContext) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cc-test-'));
    const file = path.join(dir, 'test.db');
    await initDb({ file });
    try {
      if (migrate) await runMigrations();
      await fn(file);
    } finally {
      await closeDb();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

export type ChatDb = Awaited<ReturnType<typeof openDatabase>>;

export function withChatDb(fn: (db: ChatDb) => Promise<void>) {
  return withTestDb(async () => {
    const db = await openDatabase();
    try {
      await fn(db);
    } finally {
      await db.close();
    }
  });
}
