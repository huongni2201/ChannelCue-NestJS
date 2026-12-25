import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { openDatabase, insertChunks } = await import('../dist/backend/modules/chat-hub/database.mjs');

test('openDatabase mở DB chung đã migrate; chunk mới vào chỉ mục toàn văn', withTestDb(async (schema) => {
  await withSchema(schema, async () => {
    const db = await openDatabase();
    try {
      await db.exec("INSERT INTO documents(name, content, saved_at) VALUES ('a.txt', 'xin chào', 1)");
      await insertChunks(db, [{ document_name: 'a.txt', content: 'xin chào', normalized: 'xin chao' }]);
      assert.equal((await db.get('SELECT count(*) AS n FROM document_chunks')).n, 1);
      assert.equal((await db.get("SELECT count(*) AS n FROM document_chunks_fts WHERE document_chunks_fts MATCH 'xin'")).n, 1);
      await db.exec("DELETE FROM documents WHERE name = 'a.txt'");   // xoá tầng: chunk và chỉ mục đi theo
      assert.equal((await db.get("SELECT count(*) AS n FROM document_chunks_fts WHERE document_chunks_fts MATCH 'xin'")).n, 0);
    } finally { await db.close(); }
  });
}));

test('thiếu migration thì báo lỗi tiếng Việt rõ ràng', withTestDb(async (schema) => {
  await withSchema(schema, async () => {
    await assert.rejects(openDatabase(), /Chưa chạy migration/);
  });
}, { migrate: false }));
