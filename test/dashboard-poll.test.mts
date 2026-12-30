// Lượt hỏi định kỳ của dashboard: không có gì mới thì không gửi lại toàn bộ bài.
import './helpers/env.mts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { initializeStore, getDb, flushDb } from '../dist/backend/infrastructure/store.js';
import { dashboardPoll } from '../dist/backend/modules/social/app.js';

test('đúng phiên bản thì chỉ báo không đổi; bài đổi hoặc sang phút mới thì gửi lại đủ', (t) => withTestDb(async () => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-01T10:00:10Z') });
  await initializeStore();
  getDb().posts = [{ id: 'p', kind: 'post', content: 'Một', media: [], status: 'draft', targets: [] }];
  const first: any = await dashboardPoll('');
  assert.equal(first.posts[0].content, 'Một');

  t.mock.timers.tick(4000);
  assert.deepEqual(await dashboardPoll(first.version), { unchanged: true, version: first.version });

  getDb().posts[0].content = 'Hai';
  const second: any = await dashboardPoll(first.version);
  assert.equal(second.posts[0].content, 'Hai');

  // Chữ kiểu "5 phút trước" tính lúc vẽ, nên mỗi phút vẫn phải có một lượt mới.
  t.mock.timers.tick(60_000);
  assert.equal((await dashboardPoll(second.version) as any).unchanged, undefined);
  await flushDb();
})());
