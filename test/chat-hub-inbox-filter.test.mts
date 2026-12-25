// Bộ lọc Hộp thư chạy trên mọi cuộc, không chỉ trang đầu.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { openDatabase } from '../dist/backend/modules/chat-hub/database.mjs';
import { Inbox } from '../dist/backend/modules/chat-hub/domain/inbox.mjs';

test('cuộc chưa đọc đứng thứ 120 vẫn hiện khi lọc Chưa đọc; lọc theo thẻ và đã xong', withTestDb(async () => {
  const db = await openDatabase(), inbox = new Inbox(db);
  for (let i = 0; i < 150; i++) {
    await inbox.recordMessage('web', `k${i}`, { role: 'customer', text: 'alo' });
    await db.exec('UPDATE conversations SET updated_at = $1, unread_count = $2 WHERE key = $3', [1e6 - i, i === 119 ? 1 : 0, `web:k${i}`]);
  }
  await inbox.setTags('web:k130', ['t1']);
  await db.exec('UPDATE conversations SET resolved = 1 WHERE key = $1', ['web:k140']);
  const keys = async (filter: string, tag = '') => (await inbox.listConversations('', 100, null, filter, tag)).map((c: { key: string }) => c.key);
  assert.deepEqual(await keys('unread'), ['web:k119']);
  assert.deepEqual(await keys('all', 't1'), ['web:k130']);
  assert.deepEqual(await keys('done'), ['web:k140']);
  assert.equal((await inbox.listConversations('', 200)).length, 150);
}));
