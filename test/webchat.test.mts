import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAiSettings, applyAiPatch } from '../dist/src/ai/webchat/settings.js';

test('settings AI: mặc định 4 tab mỗi loại, trình duyệt chạy ẩn, chưa chọn nhà cung cấp', () => {
  const s = readAiSettings({});
  assert.deepEqual(s.tabs, { chatgpt: 4, gemini: 4, muse: 4 });
  assert.equal(s.provider, '');
  assert.equal(s.headless, true);
});

test('settings AI: số tab kẹp trong 1–12', () => {
  const s = readAiSettings({ aiTabs: { gemini: 99, muse: 0, chatgpt: '7' } });
  assert.deepEqual(s.tabs, { chatgpt: 7, gemini: 12, muse: 1 });
});

test('settings AI: patch bỏ nhà cung cấp lạ, nhận bool headless', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiProvider: 'bing' });
  assert.equal(s.aiProvider, undefined);
  applyAiPatch(s, { aiProvider: 'muse', aiAccountId: 'acc_1', browserHeadless: false, aiTabs: { muse: 3 } });
  const r = readAiSettings(s);
  assert.equal(r.provider, 'muse');
  assert.equal(r.accountId, 'acc_1');
  assert.equal(r.headless, false);
  assert.equal(r.tabs.muse, 3);
  assert.equal(r.tabs.chatgpt, 4);
});

const { getPacks, listPlatforms } = await import('../dist/src/platforms/ops.js');

test('pack AI: ChatGPT/Gemini/Muse có miền cookie và cookie bắt buộc', () => {
  const packs = getPacks();
  assert.equal(packs.chatgpt.cookieDomain, '.chatgpt.com');
  assert.equal(packs.gemini.cookieDomain, '.google.com');
  assert.equal(packs.muse.cookieDomain, '.meta.ai');
  for (const p of ['chatgpt', 'gemini', 'muse']) {
    assert.match(packs[p].loginUrl, /^https:\/\//);
    assert.ok(packs[p].requiredCookies.length > 0, `${p} cần cookie bắt buộc để đăng nhập trực tiếp biết khi nào xong`);
  }
  const names = listPlatforms().map((p: { platform: string }) => p.platform);
  for (const p of ['chatgpt', 'gemini', 'muse']) assert.ok(names.includes(p), p);
});
