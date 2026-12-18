import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueFollowUps, normalizeDripRules, type ConvState, type DripRule } from '../dist/backend/modules/chat-hub/domain/drip.mjs';

const now = Date.parse('2026-12-19T12:00:00Z');
const min = 60_000;
const rule: DripRule = { id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Shop tặng bạn mã giảm 10% nè', active: true };
const conv = (x: Partial<ConvState> = {}): ConvState => ({
  key: 'zalo:1',
  channel: 'zalo',
  contactId: '1',
  tags: ['hoi-gia'],
  resolved: false,
  takeoverUntil: 0,
  lastCustomerAt: now - 200 * min,
  lastOutboundAt: now - 150 * min,
  ...x,
});

test('đủ điều kiện → nhắc', () => {
  assert.deepEqual(dueFollowUps([conv()], [rule], new Set(), now).map((d) => d.ruleId), ['r1']);
});

test('không nhắc: chưa đủ giờ, tin cuối của khách, đã gửi, resolved, nhân viên đang trả, thiếu thẻ, luật tắt', () => {
  const none = (c: ConvState, r: DripRule = rule, s: Set<string> = new Set()) =>
    assert.deepEqual(dueFollowUps([c], [r], s, now), []);
  none(conv({ lastOutboundAt: now - 60 * min }));
  none(conv({ lastCustomerAt: now - 10 * min }));
  none(conv(), rule, new Set(['zalo:1|r1']));
  none(conv({ resolved: true }));
  none(conv({ takeoverUntil: now + min }));
  none(conv({ tags: [] }));
  none(conv(), { ...rule, active: false });
});

test('fb: khách im quá 24 giờ → không nhắc', () => {
  assert.deepEqual(
    dueFollowUps([conv({ channel: 'fb', lastCustomerAt: now - 25 * 60 * min, lastOutboundAt: now - 24.5 * 60 * min })], [rule], new Set(), now),
    [],
  );
});

test('khớp hai luật → chỉ luật afterMinutes nhỏ nhất', () => {
  const r2: DripRule = { ...rule, id: 'r2', afterMinutes: 60 };
  assert.deepEqual(dueFollowUps([conv()], [rule, r2], new Set(), now).map((d) => d.ruleId), ['r2']);
});

test('normalizeDripRules kẹp và lọc', () => {
  assert.deepEqual(
    normalizeDripRules([
      { id: 'a', tagId: 't', afterMinutes: 5, text: 'x', active: true },
      { id: 'b', tagId: '', text: 'x' },
      { id: 'c', tagId: 't', afterMinutes: 99999, text: 'y', active: false },
    ]).map((r) => [r.id, r.afterMinutes, r.active]),
    [['a', 30, true], ['c', 4320, false]],
  );
});
