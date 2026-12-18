import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postFunnel } from '../dist/backend/modules/social/social/post-report.js';

test('postFunnel: đếm theo postKey, bài không có bình luận vẫn có dòng 0', () => {
  const posts = [
    { content: 'Bài A dài…', results: { k: { status: 'ok', url: 'https://facebook.com/x/posts/111' } } },
    { content: 'Bài B', results: { k: { status: 'ok', url: 'https://facebook.com/x/posts/222' } } },
  ];
  const items = [
    {
      kind: 'comment',
      postUrl: 'https://facebook.com/x/posts/111?comment_id=9',
      createdAt: '2026-12-18T00:00:00Z',
      auto: { steps: [{ step: 'reply', status: 'ok' }, { step: 'dm', status: 'ok' }] },
    },
    {
      kind: 'comment',
      postUrl: 'https://facebook.com/x/posts/111',
      createdAt: '2026-12-18T00:00:00Z',
    },
  ];
  const leads = [
    {
      source: 'comment-rule',
      postUrl: 'https://facebook.com/x/posts/111?comment_id=9',
      phones: ['0912345678'],
      at: '2026-12-18T00:00:00Z',
    },
  ];
  const rows = postFunnel(posts, items, leads, Date.parse('2026-12-01T00:00:00Z'));
  assert.deepEqual(
    rows.map((r) => [r.comments, r.replied, r.dms, r.phones]),
    [
      [2, 1, 1, 1],
      [0, 0, 0, 0],
    ],
  );
  assert.equal(rows[0].postUrl, 'https://facebook.com/x/posts/111');
  assert.equal(rows[0].title, 'Bài A dài…');
  assert.equal(rows[1].title, 'Bài B');
});

test('postFunnel: lọc theo since, bỏ dry/failed/skipped, chỉ tính lead comment-rule, sắp xếp phones rồi comments', () => {
  const longContent = 'A'.repeat(80);
  const posts = [
    { content: 'Bài 1', results: { a: { status: 'ok', url: 'https://facebook.com/x/posts/100' }, b: { status: 'failed', url: 'https://facebook.com/x/posts/999' } } },
    { content: longContent, results: { a: { status: 'ok', url: 'https://facebook.com/x/posts/200' } } },
    { content: 'Bài 3', results: { a: { status: 'ok', url: 'https://facebook.com/x/posts/300' } } },
  ];
  const since = Date.parse('2026-12-10T00:00:00Z');
  const items = [
    // Bài 1: 3 bình luận mới, 1 dry (không tính replied/dms), 1 tin nhắn (bỏ qua), 1 bình luận cũ (bỏ qua)
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/100', createdAt: '2026-12-15T00:00:00Z', auto: { steps: [{ step: 'reply', status: 'dry' }, { step: 'dm', status: 'failed' }] } },
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/100', createdAt: '2026-12-16T00:00:00Z' },
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/100', at: '2026-12-17T00:00:00Z' },
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/100', createdAt: '2026-12-01T00:00:00Z' },
    { kind: 'message', postUrl: 'https://facebook.com/x/posts/100', createdAt: '2026-12-18T00:00:00Z' },
    { kind: 'comment', fromSelf: true, postUrl: 'https://facebook.com/x/posts/100', createdAt: '2026-12-18T00:00:00Z' },
    // Bài 2: 1 bình luận nhưng có 2 SĐT → đứng đầu
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/200', createdAt: '2026-12-18T00:00:00Z', auto: { steps: [{ step: 'reply', status: 'ok' }, { step: 'dm', status: 'skipped' }] } },
  ];
  const leads = [
    { source: 'comment-rule', postUrl: 'https://facebook.com/x/posts/200?comment_id=1', phones: ['0912345678', '0987654321'], at: '2026-12-18T00:00:00Z' },
    // Trùng SĐT trên cùng bài không đếm hai lần
    { source: 'comment-rule', postUrl: 'https://facebook.com/x/posts/200?comment_id=2', phones: ['0912345678'], at: '2026-12-18T01:00:00Z' },
    // Lead từ nguồn khác hoặc quá cũ đều bỏ qua
    { source: 'extension', postUrl: 'https://facebook.com/x/posts/300', phones: ['0901111111'], at: '2026-12-18T00:00:00Z' },
    { source: 'comment-rule', postUrl: 'https://facebook.com/x/posts/300', phones: ['0902222222'], at: '2026-12-01T00:00:00Z' },
  ];

  const rows = postFunnel(posts, items, leads, since);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].postUrl, 'https://facebook.com/x/posts/200');
  assert.equal(rows[0].title.length, 60);
  assert.deepEqual([rows[0].comments, rows[0].replied, rows[0].dms, rows[0].phones], [1, 1, 0, 2]);
  assert.equal(rows[1].postUrl, 'https://facebook.com/x/posts/100');
  assert.deepEqual([rows[1].comments, rows[1].replied, rows[1].dms, rows[1].phones], [3, 0, 0, 0]);
  assert.equal(rows[2].postUrl, 'https://facebook.com/x/posts/300');
  assert.deepEqual([rows[2].comments, rows[2].replied, rows[2].dms, rows[2].phones], [0, 0, 0, 0]);
});
