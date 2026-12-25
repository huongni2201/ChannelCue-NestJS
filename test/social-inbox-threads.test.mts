// Hộp thư gộp theo đúng cuộc chat, không theo tên hiển thị (P1-002).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupThreads, type InboxItem } from '../frontend/src/features/social-inbox/model.ts';

const item = (id: string, extra: Partial<InboxItem>): InboxItem =>
  ({ id, accountId: 'a', platform: 'facebook', kind: 'message', status: 'new', text: id, ...extra });
const ids = (items: InboxItem[]) => groupThreads(items).map((t) => t.items.map((it) => it.id).sort().join()).sort();

test('trùng tên nhưng khác đoạn chat thì tách, cùng đoạn chat đổi tên thì gộp', () => {
  assert.deepEqual(ids([item('1', { author: 'Lan', threadId: 'T1' }), item('2', { author: 'Lan', threadId: 'T2' })]), ['1', '2']);
  assert.deepEqual(ids([item('1', { author: 'Lan', threadId: 'T1' }), item('2', { author: 'Lan Anh', threadId: 'T1' })]), ['1,2']);
});

test('bình luận không có mã cuộc: gộp theo bài và tên; không tên thì không gộp', () => {
  const c = (id: string, author: string, postUrl: string) => item(id, { kind: 'comment', author, postUrl });
  assert.deepEqual(ids([c('1', 'Lan', 'p1'), c('2', 'Lan', 'p1'), c('3', 'Lan', 'p2')]), ['1,2', '3']);
  assert.deepEqual(ids([c('1', '', 'p1'), c('2', '', 'p1')]), ['1', '2']);
});
