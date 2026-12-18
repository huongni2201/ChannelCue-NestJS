import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchKeyword,
  matchRule,
  type CommentItem,
  type CommentRule,
} from '../dist/backend/modules/social/social/comment-rules.js';

const rule: CommentRule = {
  id: 'r1',
  accountId: 'a1',
  actAs: 'p1',
  keywords: ['link', 'giá'],
  replies: ['Mình inbox bạn rồi nha'],
  dm: 'Link: https://s.shopee.vn/x',
  hidePhone: true,
  postUrls: [],
  mode: 'dry',
  active: true,
  createdAt: '2026-12-19T00:00:00.000Z',
};

const item = (text: string, extra: Partial<CommentItem> = {}): CommentItem => ({
  key: 'k',
  accountId: 'a1',
  author: 'An',
  text,
  url: 'u',
  postUrl: 'https://facebook.com/p/1',
  createdAt: '2026-12-19T01:00:00.000Z',
  ...extra,
});

test('matchKeyword: không phân biệt hoa thường và dấu, khớp nguyên từ', () => {
  assert.equal(matchKeyword('Cho mình xin LINK với', 'link'), true);
  assert.equal(matchKeyword('Gía bao nhiêu', 'giá'), true);
  assert.equal(matchKeyword('Đặt hàng ngay', 'dat'), true);
  assert.equal(matchKeyword('linking', 'link'), false);
  assert.equal(matchKeyword('xin link', ''), false);
});

test('khớp từ khóa → reply, dm, dryRun theo mode', () => {
  const a = matchRule([rule], item('xin link'), []);
  assert.ok(a);
  assert.deepEqual([a.ruleId, a.reply, a.dm, a.hide, a.dryRun], ['r1', 'Mình inbox bạn rồi nha', rule.dm, false, true]);

  const liveRule: CommentRule = { ...rule, mode: 'live', replies: ['{Chào|Hi} bạn', 'Đã gửi link'] };
  const live = matchRule([liveRule], item('xin link'), [], Date.parse('2026-12-19T01:00:00.000Z'), () => 0);
  assert.ok(live);
  assert.deepEqual([live.reply, live.dryRun], ['Chào bạn', false]);
});

test('có SĐT và hidePhone → hide, phones chuẩn hóa', () => {
  const a = matchRule([rule], item('gọi mình 0912 345 678'.replace(/ /g, '')), []);
  assert.ok(a);
  assert.equal(a.hide, true);
  assert.deepEqual(a.phones, ['0912345678']);
});

test('chỉ có SĐT, không từ khóa → hide, không reply/dm', () => {
  const a = matchRule([rule], item('0912345678'), []);
  assert.ok(a);
  assert.deepEqual([a.hide, a.reply, a.dm], [true, '', '']);
});

test('bỏ qua: fromSelf, luật tắt, khác tài khoản, khác bài, bình luận trước createdAt', () => {
  assert.equal(matchRule([rule], item('link', { fromSelf: true }), []), null);
  assert.equal(matchRule([{ ...rule, active: false }], item('link'), []), null);
  assert.equal(matchRule([rule], item('link', { accountId: 'a2' }), []), null);
  assert.equal(matchRule([{ ...rule, postUrls: ['https://facebook.com/p/2'] }], item('link'), []), null);
  assert.equal(matchRule([rule], item('link', { createdAt: '2026-12-18T00:00:00.000Z' }), []), null);

  // Cùng bài khác query string vẫn khớp qua postKey
  const samePost = matchRule([{ ...rule, postUrls: ['https://facebook.com/p/1?ref=share'] }], item('link'), []);
  assert.ok(samePost);
});

test('cùng luật + tác giả + bài trong 24 giờ → null', () => {
  const recent = [{ ruleId: 'r1', author: 'An', postUrl: 'https://facebook.com/p/1', at: '2026-12-19T00:30:00.000Z' }];
  assert.equal(matchRule([rule], item('link'), recent, Date.parse('2026-12-19T01:00:00.000Z')), null);

  // Sau 24 giờ được phép khớp lại
  const later = matchRule([rule], item('link'), recent, Date.parse('2026-12-20T00:31:00.000Z'));
  assert.ok(later);
});
