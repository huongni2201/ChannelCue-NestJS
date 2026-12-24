import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import type { CommentItem, CommentRule } from '../dist/backend/modules/social/social/comment-rules.js';

const dataDir = path.join(os.tmpdir(), `cc-comment-rules-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const {
  matchKeyword,
  matchRule,
  normalizeRule,
  listRules,
  saveRule,
  deleteRule,
  hasActiveRules,
} = await import('../dist/backend/modules/social/social/comment-rules.js');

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

test('normalizeRule: mặc định dry, active, cắt khoảng trắng, bỏ từ khóa rỗng', () => {
  const r = normalizeRule({ accountId: 'a1', keywords: [' link ', ''], replies: ['ok'], dm: 'x' }, '2026-12-19T00:00:00.000Z');
  assert.deepEqual([r.mode, r.active, r.keywords, r.createdAt], ['dry', true, ['link'], '2026-12-19T00:00:00.000Z']);
});

test('normalizeRule: không từ khóa và không hidePhone → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: [], hidePhone: false }), /ít nhất 1 từ khoá/);
});

test('normalizeRule: có từ khóa nhưng không reply và không dm → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: ['link'] }), /câu trả lời hoặc tin nhắn/);
});

test('normalizeRule: dm dài quá 1000 ký tự → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: ['link'], dm: 'x'.repeat(1001) }), /1000/);
});

test('CRUD luật: saveRule tạo mới, cập nhật giữ createdAt, kiểm tra tài khoản, hasActiveRules, deleteRule', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'a1', platform: 'facebook', label: 'FB 1' }];

    assert.throws(() => saveRule({ accountId: 'missing', keywords: ['link'], dm: 'x' }), /tài khoản/);
    assert.equal(hasActiveRules('a1'), false);

    const created = saveRule({ accountId: 'a1', actAs: 'p1', keywords: [' link ', ''], replies: ['ok'], dm: 'x' });
    assert.equal(created.mode, 'dry');
    assert.equal(created.active, true);
    assert.equal(listRules().length, 1);
    assert.equal(hasActiveRules('a1'), true);

    const updated = saveRule({ ...created, mode: 'live', active: false, createdAt: '1999-01-01T00:00:00.000Z' });
    assert.equal(updated.id, created.id);
    assert.equal(updated.createdAt, created.createdAt);
    assert.equal(updated.mode, 'live');
    assert.equal(updated.active, false);
    assert.equal(listRules().length, 1);
    assert.equal(hasActiveRules('a1'), false);

    assert.deepEqual(deleteRule(created.id), { ok: true });
    assert.equal(listRules().length, 0);
  } finally {
    await store.flushDb();
  }
}));
