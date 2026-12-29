// Hộp thư chỉ hứa "app tự quét" khi vòng tự quét đang bật thật.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const store = await import('../dist/backend/infrastructure/store.js');
const { listInbox, refreshAccount } = await import('../dist/backend/modules/social/social/inbox.js');
const { registerTicker } = await import('../dist/backend/modules/social/queue/tasks.js');

test('câu báo Hộp thư đi theo việc tự quét đang bật hay tắt', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: {} }];
    db.inboxState = { a1: { lastPollAt: new Date().toISOString(), nextAt: new Date(Date.now() + 600_000).toISOString() } };

    assert.equal(listInbox().autoScan, false);
    const off = await refreshAccount('a1');
    assert.match(off.note!, /Tự quét đang tắt/);
    assert.doesNotMatch(off.note!, /không cần bấm|tự hiện/);

    registerTicker('inbox', 60_000, () => {});
    assert.equal(listInbox().autoScan, true);
    assert.match((await refreshAccount('a1')).note!, /app tự quét tiếp lúc/);
  } finally { await store.flushDb(); }
}));
