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

const { rewriteMany } = await import('../dist/src/ai/webchat/rewrite.js');
const { buildPrompt, keepsFacts } = await import('../dist/src/ai/webchat/prompt.js');
const { RateLimitError } = await import('../dist/src/ai/webchat/types.js');

const noSleep = async () => {};
/** Driver giả: `replies[text]` là bản trả về hoặc hàm ném lỗi; đo số chat chạy cùng lúc. */
function fakeDriver(replies: (text: string) => string | Error) {
  const state = { active: 0, peak: 0, prompts: [] as string[] };
  const lastPrompt = new WeakMap<object, string>();
  return {
    state,
    driver: {
      url: 'https://fake.test/',
      async newChat(page: object) { state.active++; state.peak = Math.max(state.peak, state.active); lastPrompt.delete(page); await new Promise((r) => setTimeout(r, 5)); },
      async send(page: object, prompt: string) { lastPrompt.set(page, prompt); state.prompts.push(prompt); },
      async readReply(page: object) {
        try {
          const p = lastPrompt.get(page) ?? '';
          const r = replies(p.split('<<<')[1]?.split('>>>')[0].trim() ?? p);
          if (r instanceof Error) throw r;
          return r;
        } finally { state.active--; }
      },
    },
  };
}
const fakeSession = () => {
  const s = { closed: 0, pages: 0 };
  return { s, open: async () => ({ newPage: async () => ({ id: ++s.pages }) as never, close: async () => { s.closed++; } }) };
};
const jobs = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `g${i}`, text: `Bài số ${i} gọi 0901234567` }));

test('prompt: chứa bản gốc và ép chỉ trả bản viết lại', () => {
  const p = buildPrompt('Xin chào');
  assert.match(p, /Xin chào/);
  assert.match(p, /không hỏi lại/i);
});

test('keepsFacts: giữ link và dãy số ≥6 chữ số; rỗng là lỗi', () => {
  const orig = 'Tour 1.500.000đ, gọi 0901 234 567 xem https://x.vn/a nhé';
  assert.equal(keepsFacts(orig, 'Giá chỉ 1.500.000đ. Liên hệ 0901 234 567 — https://x.vn/a'), true);
  assert.equal(keepsFacts(orig, 'Giá chỉ 1.500.000đ. Liên hệ 0901234567 — https://x.vn/a'), true);
  assert.equal(keepsFacts(orig, 'Gọi 0901 234 567 https://x.vn/a'), false); // mất giá
  assert.equal(keepsFacts(orig, 'Giá 1.500.000đ 0901 234 567'), false); // mất link
  assert.equal(keepsFacts('Chào', ''), false);
  assert.equal(keepsFacts('Chào', '   '), false);
});

test('rewriteMany: không quá `tabs` chat cùng lúc, đủ kết quả, onResult cho từng bản', async () => {
  const { driver, state } = fakeDriver((t) => `${t} (viết lại)`);
  const { s, open } = fakeSession();
  const seen: string[] = [];
  const out = await rewriteMany(jobs(5), { driver, open, tabs: 2, sleep: noSleep, onResult: (o) => { seen.push(o.key); } });
  assert.equal(out.length, 5);
  assert.ok(out.every((o) => o.ok), JSON.stringify(out));
  assert.deepEqual([...seen].sort(), ['g0', 'g1', 'g2', 'g3', 'g4']);
  assert.ok(state.peak <= 2 && state.peak >= 1, `peak=${state.peak}`);
  assert.equal(s.pages, 2);
  assert.equal(s.closed, 1);
});

test('rewriteMany: trả rỗng, mất số điện thoại, hoặc lỗi lạ chỉ làm hỏng đúng bản đó', async () => {
  const { driver } = fakeDriver((t) => (t.includes('số 0') ? '' : t.includes('số 1') ? 'Gọi 0900000000' : t.includes('số 2') ? new Error('lạ') : `${t}!`));
  const out = await rewriteMany(jobs(4), { driver, open: fakeSession().open, tabs: 1, sleep: noSleep });
  const by = Object.fromEntries(out.map((o) => [o.key, o]));
  assert.equal(by.g0.ok, false);
  assert.equal(by.g1.ok, false);
  assert.equal(by.g2.ok, false);
  assert.equal(by.g3.ok, true);
});

test('rewriteMany: giới hạn tốc độ ở một tab thì dừng lấy việc mới, phần còn lại failed, vẫn đóng phiên', async () => {
  const { driver } = fakeDriver((t) => (t.includes('số 1') ? new RateLimitError('quá nhiều yêu cầu') : `${t}!`));
  const { s, open } = fakeSession();
  const out = await rewriteMany(jobs(6), { driver, open, tabs: 1, sleep: noSleep });
  assert.equal(out.length, 6);
  assert.equal(out.find((o) => o.key === 'g0')!.ok, true);
  for (const k of ['g1', 'g2', 'g3', 'g4', 'g5']) {
    const o = out.find((x) => x.key === k)!;
    assert.equal(o.ok, false, k);
    assert.match((o as { error: string }).error, /quá nhiều yêu cầu|giới hạn|chặn/i);
  }
  assert.equal(s.closed, 1);
});

test('rewriteMany: shouldStop dừng lấy việc mới và không ghi bản nào cho phần chưa chạy', async () => {
  const { driver } = fakeDriver((t) => `${t}!`);
  let calls = 0;
  const out = await rewriteMany(jobs(5), { driver, open: fakeSession().open, tabs: 1, sleep: noSleep, shouldStop: () => calls++ >= 2 });
  assert.equal(out.length, 2);
});

test('rewriteMany: không mở được phiên thì mọi bản failed với lỗi đó, không ném ra ngoài', async () => {
  const { driver } = fakeDriver((t) => t);
  const out = await rewriteMany(jobs(3), { driver, open: async () => { throw new Error('không thấy Chrome'); }, tabs: 4, sleep: noSleep });
  assert.equal(out.length, 3);
  assert.ok(out.every((o) => !o.ok && /không thấy Chrome/.test(o.error)));
});

const { driverFor } = await import('../dist/src/ai/webchat/index.js');

test('driverFor: chọn đúng trang theo nhà cung cấp, lạ thì ném lỗi', () => {
  assert.match(driverFor('chatgpt').url, /^https:\/\/chatgpt\.com/);
  assert.match(driverFor('gemini').url, /gemini\.google\.com/);
  assert.match(driverFor('muse').url, /meta\.ai/);
  assert.throws(() => driverFor('bing' as never), /bing/);
});

const { groupsToRewrite, postText, MAX_BACKGROUND_CHARS } = await import('../dist/src/social/rotation-text.js');

const ok = (text: string) => ({ text, provider: 'chatgpt', at: 'x', status: 'ok' as const });
const bad = { text: '', provider: 'chatgpt', at: 'x', status: 'failed' as const, error: 'lỗi' };

test('rotation-text: missing bỏ nhóm đã có bản (cả failed), failed chỉ trả nhóm lỗi', () => {
  const groups = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const rewrites = { a: ok('A'), b: bad };
  assert.deepEqual(groupsToRewrite(groups, rewrites, 'missing'), ['c']);
  assert.deepEqual(groupsToRewrite(groups, rewrites, 'failed'), ['b']);
  assert.deepEqual(groupsToRewrite(groups, undefined, 'missing'), ['a', 'b', 'c']);
});

test('rotation-text: lỗi hoặc thiếu bản viết lại thì đăng bản gốc', () => {
  assert.equal(postText(ok('mới'), 'gốc', 'status'), 'mới');
  assert.equal(postText(bad, 'gốc', 'status'), 'gốc');
  assert.equal(postText(undefined, 'gốc', 'status'), 'gốc');
});

test('rotation-text: nền màu dùng bản gốc khi bản viết lại quá 130 ký tự', () => {
  assert.equal(MAX_BACKGROUND_CHARS, 130);
  assert.equal(postText(ok('x'.repeat(131)), 'gốc', 'background'), 'gốc');
  assert.equal(postText(ok('x'.repeat(130)), 'gốc', 'background').length, 130);
  assert.equal(postText(ok('x'.repeat(500)), 'gốc', 'photo').length, 500);
});

const { rewriteProblem } = await import('../dist/src/ai/webchat/prompt.js');
const { assertUsable } = await import('../dist/src/ai/webchat/common.js');

test('keepsFacts: giá dạng 500k / 2tr5 / 1,500,000 phải còn; "5 khách" không phải giá', () => {
  assert.equal(keepsFacts('Tour chỉ 500k mỗi người', 'Chỉ 300k thôi nhé'), false);
  assert.equal(keepsFacts('Tour chỉ 500k mỗi người', 'Mỗi người chỉ 500k'), true);
  assert.equal(keepsFacts('Giá 2tr5 trọn gói', 'Trọn gói 2tr5'), true);
  assert.equal(keepsFacts('Giá 2tr5 trọn gói', 'Trọn gói 3tr'), false);
  assert.equal(keepsFacts('Giá 1.500.000đ', 'Chỉ 1,500,000đ'), true);
  assert.equal(keepsFacts('Đoàn 5 khách', 'Nhóm năm khách'), true);
});

test('rewriteProblem: chặn câu hỏi lại, lời dẫn, bản quá ngắn/dài và dấu <<< >>>; bản tốt trả rỗng', () => {
  const orig = 'Tour Đà Nẵng 3 ngày 2 đêm, trọn gói, khởi hành mỗi cuối tuần. Nhắn mình nhé!';
  assert.equal(rewriteProblem(orig, 'Chuyến Đà Nẵng 3 ngày 2 đêm trọn gói, cuối tuần nào cũng đi. Inbox mình nha!'), '');
  assert.notEqual(rewriteProblem(orig, 'Bạn muốn giọng văn nào?'), '');
  assert.notEqual(rewriteProblem(orig, 'Đây là bản viết lại: Chuyến Đà Nẵng 3 ngày 2 đêm trọn gói, cuối tuần nào cũng đi.'), '');
  assert.notEqual(rewriteProblem(orig, 'Ok'), '');
  assert.notEqual(rewriteProblem(orig, orig.repeat(4)), '');
  assert.notEqual(rewriteProblem(orig, `<<<${orig}>>>`), '');
  assert.notEqual(rewriteProblem(orig, ''), '');
});

test('assertUsable: chữ "too many requests" nằm trong bài viết không bị coi là bị chặn; banner thật thì có', async () => {
  const page = (alerts: string[], title = 'ChatGPT') => ({
    url: () => 'https://chatgpt.com/',
    title: async () => title,
    locator: () => ({ allInnerTexts: async () => alerts, innerText: async () => 'bài viết có chữ too many requests trong thân trang' }),
  }) as never;
  const opts = { blocked: /too many requests|just a moment/i, loggedOut: /\/auth\/login/, name: 'ChatGPT' };
  await assertUsable(page([]), opts); // không ném
  await assert.rejects(assertUsable(page(['Too many requests']), opts), RateLimitError);
  await assert.rejects(assertUsable(page([], 'Just a moment...'), opts), RateLimitError);
});
