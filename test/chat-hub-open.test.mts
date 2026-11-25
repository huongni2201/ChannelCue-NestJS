import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const { openDatabase, insertChunks } = await import('../dist/backend/modules/chat-hub/postgres.mjs');

test('openDatabase dùng schema hiện hành, không tự tạo schema khác', withTestDb(async (schema) => {
  await voiSchema(schema, async () => {
    const db = await openDatabase();
    try {
      await db.exec("INSERT INTO documents(name, content, saved_at) VALUES ('a.txt', 'xin chào', 1)");
      await insertChunks(db, [{ document_name: 'a.txt', content: 'xin chào', normalized: 'xin chao' }]);
      assert.equal((await db.get('SELECT count(*) AS n FROM document_chunks')).n, 1);
      assert.equal((await db.get("SELECT to_regnamespace('kenh_chat') AS n")).n, null);
    } finally { await db.close(); }
  });
}));

test('thiếu migration thì báo lỗi tiếng Việt rõ ràng', withTestDb(async (schema) => {
  await voiSchema(schema, async () => {
    await assert.rejects(openDatabase(), /Chưa chạy migration/);
  });
}, { migrate: false }));
