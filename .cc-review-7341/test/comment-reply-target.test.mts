// Trả lời bình luận phải trúng đúng bình luận đó; không chắc thì báo lỗi chứ không đoán.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { commentLink } = await import('../dist/backend/modules/social/social/browser.js');
const { replyFacebook } = await import('../dist/backend/modules/social/social/inbox.js');

const acc = { id: 'fb1', platform: 'facebook', cookies: {}, extra: {} };

test('bộ chọn đúng bình luận: cha không khớp câu trả lời con, con thì theo mã con', () => {
  assert.equal(commentLink('https://facebook.com/a/posts/1?comment_id=12'), 'a[href*="comment_id=12"]:not([href*="reply_comment_id="])');
  assert.equal(commentLink('https://facebook.com/a/posts/1?comment_id=12&reply_comment_id=34'), 'a[href*="reply_comment_id=34"]');
  assert.equal(commentLink('https://facebook.com/a/posts/1?comment_id=Y29tbWVudDox%3D&__tn__=R'), 'a[href*="comment_id=Y29tbWVudDox%3D"]:not([href*="reply_comment_id="])');
  assert.equal(commentLink('https://facebook.com/a/posts/1'), '');
});

test('có mã bình luận thì trả lời đúng link đó', async () => {
  const calls: unknown[][] = [];
  const item = { url: 'https://facebook.com/a/posts/1?comment_id=12', text: 'Ib em' };
  await replyFacebook(acc as never, item, 'dạ', { io: { replyToComment: (async (...a: unknown[]) => { calls.push([a[1], a[2]]); return { ok: true }; }) as never } });
  assert.deepEqual(calls, [[item.url, 'dạ']]);
});

test('không có mã bình luận thì không đoán theo chữ, không đăng bình luận gốc', async () => {
  const item = { url: 'https://facebook.com/a/posts/1', text: 'Ib em' };
  await assert.rejects(
    replyFacebook(acc as never, item, 'dạ', { io: { replyToComment: (async () => assert.fail('không được gửi')) as never } }),
    /không xác định được đúng bình luận/);
});
