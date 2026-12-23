import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAiSettings, applyAiPatch } from '../dist/backend/modules/social/ai/webchat/settings.js';

test('settings AI: mặc định 4 tab mỗi loại, trình duyệt chạy ẩn, chưa chọn nhà cung cấp', () => {
  const s = readAiSettings({});
  assert.deepEqual(s.tabs, { chatgpt: 4, gemini: 4, muse: 4 });
  assert.equal(s.provider, '');
  assert.equal(s.headless, true);
  assert.equal(s.maxAccounts, 4);
});

test('settings AI: số tài khoản chạy song song kẹp trong 1–12', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiMaxAccounts: 50 });
  assert.equal(readAiSettings(s).maxAccounts, 12);
  applyAiPatch(s, { aiMaxAccounts: 2 });
  assert.equal(readAiSettings(s).maxAccounts, 2);
});

test('settings AI: số tab kẹp trong 1–12', () => {
  const s = readAiSettings({ aiTabs: { gemini: 99, muse: 0, chatgpt: '7' } });
  assert.deepEqual(s.tabs, { chatgpt: 7, gemini: 12, muse: 1 });
});

test('settings AI: patch bỏ nhà cung cấp lạ, nhận bool headless', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiProvider: 'bing' });
  assert.equal(s.aiProvider, undefined);
  applyAiPatch(s, { aiProvider: 'muse', browserHeadless: false, aiTabs: { muse: 3 } });
  const r = readAiSettings(s);
  assert.equal(r.provider, 'muse');
  assert.equal(r.headless, false);
  assert.equal(r.tabs.muse, 3);
  assert.equal(r.tabs.chatgpt, 4);
});

test('settings AI: mỗi việc một nhà cung cấp riêng, việc chưa lưu riêng dùng aiProvider cũ', () => {
  const s: Record<string, unknown> = { aiProvider: 'gemini' };
  applyAiPatch(s, { aiUse: { media: { provider: 'muse' }, video: { provider: 'chatgpt' }, write: { provider: 'bing' } } });
  assert.equal(readAiSettings(s, 'media').provider, 'muse');
  assert.equal(readAiSettings(s, 'video').provider, 'chatgpt');
  assert.equal(readAiSettings(s, 'write').provider, 'gemini'); // 'bing' bị bỏ → còn cặp cũ
  assert.equal(readAiSettings(s, 'research').provider, 'gemini');
  applyAiPatch(s, { aiUse: { research: { provider: '' }, video: { provider: '' } } });
  assert.equal(readAiSettings(s, 'research').provider, ''); // chủ động bỏ chọn không rơi về cặp cũ
  assert.equal(readAiSettings(s, 'video').provider, '');
});

const { getPacks, listPlatforms } = await import('../dist/backend/modules/social/platforms/ops.js');

test('pack AI: ChatGPT/Gemini/Muse có miền cookie và cookie bắt buộc', () => {
  const packs = getPacks();
  assert.equal(packs.chatgpt.cookieDomain, '.chatgpt.com');
  assert.equal(packs.gemini.cookieDomain, '.google.com');
  assert.equal(packs.muse.cookieDomain, '.muse.ai');
  for (const p of ['chatgpt', 'gemini', 'muse']) {
    assert.match(packs[p].loginUrl, /^https:\/\//);
    assert.ok(packs[p].requiredCookies.length > 0, `${p} cần cookie bắt buộc để đăng nhập trực tiếp biết khi nào xong`);
  }
  const names = listPlatforms().map((p: { platform: string }) => p.platform);
  for (const p of ['chatgpt', 'gemini', 'muse']) assert.ok(names.includes(p), p);
});

const { rewriteMany } = await import('../dist/backend/modules/social/ai/webchat/rewrite.js');
const { buildPrompt, keepsFacts } = await import('../dist/backend/modules/social/ai/webchat/prompt.js');
const { RateLimitError } = await import('../dist/backend/modules/social/ai/webchat/types.js');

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

const { driverFor } = await import('../dist/backend/modules/social/ai/webchat/index.js');

test('driverFor: chọn đúng trang theo nhà cung cấp, lạ thì ném lỗi', () => {
  assert.match(driverFor('chatgpt').url, /^https:\/\/chatgpt\.com/);
  assert.match(driverFor('gemini').url, /gemini\.google\.com/);
  assert.match(driverFor('muse').url, /muse\.ai/);
  assert.throws(() => driverFor('bing' as never), /bing/);
});

const { groupsToRewrite, postText, MAX_BACKGROUND_CHARS } = await import('../dist/backend/modules/social/social/rotation-text.js');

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

const { rewriteProblem } = await import('../dist/backend/modules/social/ai/webchat/prompt.js');
const { assertUsable, dismissOverlays, isTransientStatusText, pickOverlayButton, stableText, waitMedia } = await import('../dist/backend/modules/social/ai/webchat/common.js');
const { formatGeminiReply, looksLikeIncompleteJson } = await import('../dist/backend/modules/social/ai/webchat/gemini.js');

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

test('gemini web: formatGeminiReply bọc sạch thẻ code-block JSON và bỏ dòng cảnh báo UI', () => {
  const sampleJson = JSON.stringify({
    scenes: [
      {
        duration: 0.94,
        narration: 'Cuối tuần này lên đồ đi chơi sao cho',
        onScreenText: 'Lên đồ cuối tuần?',
        visualPrompt: 'Vertical 9:16 lifestyle fashion shot, young Vietnamese woman smiling',
      },
    ],
  }, null, 2);

  const out = formatGeminiReply({
    fullText: 'JSON\nSử dụng mã một cách thận trọng.',
    codeBlocks: [{ lang: 'JSON', code: sampleJson }],
  });
  assert.equal(out, `\`\`\`json\n${sampleJson}\n\`\`\``);
  assert.equal(looksLikeIncompleteJson(out), false);

  const withReport = formatGeminiReply({
    fullText: '## Báo cáo\nNội dung ngắn\nSử dụng mã một cách thận trọng.',
    codeBlocks: [{ lang: 'json', code: '{"videos":[{"link":"https://tiktok.com/@a/video/1"}]}' }],
  });
  assert.match(withReport, /## Báo cáo/);
  assert.match(withReport, /```json\n\{"videos":/);
  assert.doesNotMatch(withReport, /thận trọng/);

  assert.equal(looksLikeIncompleteJson('```json\n{\n  "scenes": [\n    { "duration": 0.94'), true);
  assert.equal(looksLikeIncompleteJson('Xin chào bạn'), false);
});

test('isTransientStatusText: nhận diện đúng trạng thái tìm kiếm/tư duy tạm và không chặn báo cáo thật', () => {
  assert.equal(isTransientStatusText(''), true);
  assert.equal(isTransientStatusText('Đang tìm kiếm trên web'), true);
  assert.equal(isTransientStatusText('Đang tìm kiếm trên web…'), true);
  assert.equal(isTransientStatusText('Hiển thị quá trình tư duy\nĐang tìm kiếm trên web'), true);
  assert.equal(isTransientStatusText('Searching the web...'), true);
  assert.equal(isTransientStatusText('Thinking'), true);
  assert.equal(isTransientStatusText('Thought for 8 seconds'), true);

  assert.equal(isTransientStatusText('## Tóm tắt\n- Đang tìm kiếm trên web là hành vi phổ biến'), false);
  assert.equal(isTransientStatusText('{"videos":[]}'), false);
  assert.equal(isTransientStatusText('Quần áo nữ mùa hè đang bán chạy nhờ chất vải mát và phom dáng gọn.'), false);
});

test('stableText: bỏ qua "Đang tìm kiếm trên web" dù isBusy=false, chỉ trả về khi có nội dung thật ổn định', async () => {
  const frames = [
    'Đang tìm kiếm trên web',
    'Đang tìm kiếm trên web',
    'Đang tìm kiếm trên web',
    'Đang suy nghĩ...',
    '## Tóm tắt\n- Xu hướng váy linen tăng mạnh.',
    '## Tóm tắt\n- Xu hướng váy linen tăng mạnh.',
    '## Tóm tắt\n- Xu hướng váy linen tăng mạnh.',
  ];
  let idx = 0;
  const fakePage = {
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 15)); },
  } as never;

  const out = await stableText(
    fakePage,
    async () => frames[Math.min(idx++, frames.length - 1)],
    { isBusy: async () => false, settleMs: 25, timeoutMs: 2000 },
  );
  assert.match(out, /Xu hướng váy linen/);
});

test('stableText: báo lỗi rõ nếu quá giờ mà AI vẫn chỉ hiện trạng thái tạm', async () => {
  const fakePage = {
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 15)); },
  } as never;
  await assert.rejects(
    () => stableText(fakePage, async () => 'Đang tìm kiếm trên web', { isBusy: async () => false, settleMs: 20, timeoutMs: 90 }),
    /Đang tìm kiếm trên web/,
  );
});

test('pickOverlayButton: ưu tiên nút Đồng ý / Agree trên hộp thoại tải tệp, không chọn Huỷ', () => {
  assert.deepEqual(
    pickOverlayButton([
      { index: 0, text: 'Huỷ' },
      { index: 1, text: 'Đồng ý' },
    ]),
    { index: 1, label: 'Đồng ý' },
  );
  assert.deepEqual(
    pickOverlayButton([
      { index: 0, text: 'Cancel' },
      { index: 1, text: 'Agree' },
    ]),
    { index: 1, label: 'Agree' },
  );
  assert.deepEqual(
    pickOverlayButton([
      { index: 0, text: 'Đóng' },
      { index: 1, text: 'Đã hiểu' },
    ]),
    { index: 1, label: 'Đã hiểu' },
  );
  assert.deepEqual(
    pickOverlayButton([{ index: 0, text: '', ariaLabel: 'Close' }]),
    { index: 0, label: 'Close' },
  );
  assert.equal(pickOverlayButton([{ index: 0, text: 'Huỷ' }, { index: 1, text: 'Tìm hiểu thêm' }]), null);
});

test('dismissOverlays: tự bấm nút Đồng ý để đóng hộp thoại tải tệp thay vì chỉ bấm Escape', async () => {
  let open = true;
  const clicked: number[] = [];
  let escaped = 0;
  const fakePage = {
    evaluate: async () => (open
      ? { text: 'Tạo nội dung từ hình ảnh và tệp ...', buttons: [{ index: 0, text: 'Huỷ', ariaLabel: '' }, { index: 1, text: 'Đồng ý', ariaLabel: '' }] }
      : null),
    locator: () => ({
      nth: (idx: number) => ({
        click: async () => { clicked.push(idx); open = false; },
        evaluate: async () => {},
      }),
      last: () => ({ click: async () => {} }),
    }),
    keyboard: { press: async () => { escaped++; } },
    waitForTimeout: async () => {},
  } as never;

  const gone = await dismissOverlays(fakePage, 'gemini');
  assert.equal(gone, true);
  assert.deepEqual(clicked, [1]);
  assert.equal(escaped, 0);
});

test('isTransientStatusText: nhận diện trạng thái đang tạo ảnh/video của Gemini', () => {
  assert.equal(isTransientStatusText('Đang tạo hình ảnh của bạn'), true);
  assert.equal(isTransientStatusText('Đang tạo ảnh của bạn…'), true);
  assert.equal(isTransientStatusText('Creating your image...'), true);
  assert.equal(isTransientStatusText('Generating image'), true);
  assert.equal(isTransientStatusText('Tôi không thể tạo hình ảnh theo yêu cầu này.'), false);
});

test('waitMedia: khi fetch(blob:) thất bại thì trích ảnh sạch qua canvas, không chụp screenshot dính UI', async () => {
  const pngPayload = Buffer.alloc(1024, 0xab);
  const canvasDataUrl = `data:image/png;base64,${pngPayload.toString('base64')}`;
  let screenshotCalled = 0;
  let evalCalls = 0;
  const fakePage = {
    evaluate: async (_fn: unknown, arg: unknown) => {
      evalCalls++;
      // 1-2: probe tìm thấy blob: ảnh ổn định; 3: fetch(blob:) thất bại trả ""; 4: extractImageViaCanvas trả dataURL sạch
      if (Array.isArray(arg) && arg.length === 3) {
        return { hasReply: true, src: 'blob:https://gemini.google.com/fake-img', pending: false };
      }
      if (typeof arg === 'string') {
        return ''; // giả lập fetch(blob:) bị lỗi sau revokeObjectURL
      }
      if (Array.isArray(arg) && arg.length === 2) {
        return canvasDataUrl;
      }
      return '';
    },
    locator: () => ({
      last: () => ({
        locator: () => ({
          filter: () => ({
            count: async () => { screenshotCalled++; return 0; },
          }),
        }),
      }),
    }),
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  const res = await waitMedia(fakePage, 'image', {
    reply: 'model-response',
    isBusy: async () => false,
    stableMs: 15,
    pollMs: 10,
    timeoutMs: 2000,
  });
  assert.equal(res.type, 'image/png');
  assert.deepEqual(res.buf, pngPayload);
  assert.equal(screenshotCalled, 0, 'không được fallback sang screenshot khi canvas đã trích được ảnh sạch');
  assert.ok(evalCalls >= 4);
});

test('waitMedia: AI trả lời xong bằng chữ (không tạo ảnh) thì báo lỗi sớm kèm nội dung phản hồi', async () => {
  const fakePage = {
    evaluate: async () => ({ hasReply: true, src: '', pending: false }),
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  await assert.rejects(
    () => waitMedia(fakePage, 'image', {
      reply: 'model-response',
      isBusy: async () => false,
      isDone: async () => true,
      readText: async () => 'Tôi không thể tạo hình ảnh này vì giới hạn chính sách.',
      textOnlyGraceMs: 25,
      pollMs: 10,
      timeoutMs: 5000,
    }),
    /trả lời bằng chữ.*giới hạn chính sách/,
  );
});

test('waitMedia: không báo lỗi sớm khi AI đang tạo ảnh (pending=true hoặc chữ trạng thái tạm)', async () => {
  const pngPayload = Buffer.alloc(1024, 0xcd);
  const canvasDataUrl = `data:image/png;base64,${pngPayload.toString('base64')}`;
  let poll = 0;
  const fakePage = {
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (Array.isArray(arg) && arg.length === 3) {
        poll++;
        if (poll <= 3) return { hasReply: true, src: '', pending: true };
        return { hasReply: true, src: 'blob:https://gemini.google.com/ready-img', pending: false };
      }
      if (typeof arg === 'string') return '';
      if (Array.isArray(arg) && arg.length === 2) return canvasDataUrl;
      return '';
    },
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  const res = await waitMedia(fakePage, 'image', {
    reply: 'model-response',
    isBusy: async () => false,
    isDone: async () => true,
    readText: async () => 'Đang tạo hình ảnh của bạn',
    textOnlyGraceMs: 15,
    stableMs: 15,
    pollMs: 10,
    timeoutMs: 3000,
  });
  assert.equal(res.type, 'image/png');
  assert.deepEqual(res.buf, pngPayload);
});

const { isMuseLoggedOutUrl, filterMuseReplyText, muse: museDriver } = await import('../dist/backend/modules/social/ai/webchat/muse.js');

test('muse: nhận diện URL hết phiên OIDC/auth.meta.com và bỏ echo prompt người dùng', () => {
  assert.equal(isMuseLoggedOutUrl('https://auth.meta.com/login'), true);
  assert.equal(isMuseLoggedOutUrl('https://muse.ai/oidc/logged-out'), true);
  assert.equal(isMuseLoggedOutUrl('https://muse.ai/auth_platform/consent'), true);
  assert.equal(isMuseLoggedOutUrl('https://muse.ai/'), false);
  assert.equal(isMuseLoggedOutUrl('https://muse.ai/thread/main'), false);

  const prompt = 'Hãy tạo MỘT video quảng cáo sản phẩm dài khoảng 15 giây, tỉ lệ 9:16 từ ảnh storyboard 3x3.';
  assert.equal(filterMuseReplyText(prompt, prompt), '');
  assert.equal(filterMuseReplyText('Đã hoàn tất video 15 giây theo 9 khung storyboard.', prompt), 'Đã hoàn tất video 15 giây theo 9 khung storyboard.');
});

test('muse: newChat phát hiện màn đăng nhập native-auth-access-pane trên muse.ai và báo hết phiên ngay', async () => {
  const fakePage = {
    url: () => 'https://muse.ai/',
    title: async () => 'Muse — Your Personal AI Agent from Meta',
    goto: async () => {},
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (Array.isArray(arg) && String(arg[0]).includes('native-auth-access-pane')) return true;
      return false;
    },
    locator: () => ({
      allInnerTexts: async () => [],
      first: () => ({
        waitFor: async () => {},
      }),
    }),
  } as never;

  await assert.rejects(() => museDriver.newChat(fakePage), /chưa đăng nhập Muse/i);
});

test('waitMedia: hỗ trợ excludeUrls và allowDocumentFallback cho video mới từ Muse', async () => {
  const mp4Buf = Buffer.alloc(1024, 0x42);
  let sawExcluded = false;
  let sawFallback = false;
  const fakePage = {
    url: () => 'https://muse.ai/thread/main',
    context: () => ({
      request: {
        get: async (url: string) => {
          assert.equal(url, 'https://muse.ai/api/video-proxy?id=new-clip');
          return {
            ok: () => true,
            headers: () => ({ 'content-type': 'video/mp4' }),
            body: async () => mp4Buf,
          };
        },
      },
    }),
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (Array.isArray(arg) && arg.length === 5) {
        sawExcluded = Array.isArray(arg[3]) && arg[3].includes('https://muse.ai/media/raw/old.mp4');
        sawFallback = arg[4] === true;
        return { hasReply: true, src: 'https://muse.ai/api/video-proxy?id=new-clip', pending: false };
      }
      return '';
    },
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  const res = await waitMedia(fakePage, 'video', {
    reply: '[data-testid*="message" i]',
    excludeUrls: ['https://muse.ai/media/raw/old.mp4'],
    allowDocumentFallback: true,
    isBusy: async () => false,
    stableMs: 15,
    pollMs: 10,
    timeoutMs: 2000,
  });
  assert.equal(sawExcluded, true);
  assert.equal(sawFallback, true);
  assert.equal(res.type, 'video/mp4');
  assert.deepEqual(res.buf, mp4Buf);
});

const { muse, waitMuseMedia } = await import('../dist/backend/modules/social/ai/webchat/muse.js');

test('muse: bỏ qua video cũ trước khi gửi và lấy được video mới toàn trang không cần selector khung tin nhắn', async () => {
  const videoPayload = Buffer.alloc(2048, 0xab);
  let sent = false;
  let filled = '';
  const fakePage = {
    url: () => 'https://muse.ai/',
    title: async () => 'Muse',
    on: () => {},
    locator: () => ({
      allInnerTexts: async () => [],
      first: () => ({
        fill: async (p: string) => { filled = p; },
      }),
    }),
    keyboard: {
      press: async () => { sent = true; },
    },
    context: () => ({
      request: {
        get: async (u: string) => ({
          ok: () => u === 'https://cdn.muse.ai/new-video.mp4',
          headers: () => ({ 'content-type': 'video/mp4' }),
          body: async () => videoPayload,
        }),
      },
    }),
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (!arg) {
        return ['https://cdn.muse.ai/old-video.mp4'];
      }
      if (Array.isArray(arg) && arg.length === 2) {
        const seen = new Set(arg[1] as string[]);
        if (!sent) return seen.has('https://cdn.muse.ai/old-video.mp4') ? '' : 'https://cdn.muse.ai/old-video.mp4';
        return seen.has('https://cdn.muse.ai/new-video.mp4') ? '' : 'https://cdn.muse.ai/new-video.mp4';
      }
      return '';
    },
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  await muse.send(fakePage, 'Tạo video test');
  assert.equal(filled, 'Tạo video test');
  const res = await waitMuseMedia(fakePage, 'video', {
    stableMs: 15,
    pollMs: 10,
    timeoutMs: 2000,
    skipUsableCheck: true,
  });
  assert.equal(res.type, 'video/mp4');
  assert.deepEqual(res.buf, videoPayload);
});

test('muse: khi thẻ video dùng blob: không fetch được thì fallback sang URL video bắt từ mạng', async () => {
  const videoPayload = Buffer.alloc(2048, 0xef);
  const listeners = new Map<string, (arg: unknown) => void>();
  const fakePage = {
    url: () => 'https://muse.ai/',
    title: async () => 'Muse',
    on: (ev: string, fn: (arg: unknown) => void) => { listeners.set(ev, fn); },
    locator: () => ({
      allInnerTexts: async () => [],
      first: () => ({
        fill: async () => {},
      }),
    }),
    keyboard: { press: async () => {} },
    context: () => ({
      request: {
        get: async (u: string) => ({
          ok: () => u === 'https://video.fbcdn.net/generated.mp4',
          headers: () => ({ 'content-type': 'video/mp4' }),
          body: async () => videoPayload,
        }),
      },
    }),
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (!arg) return [];
      if (Array.isArray(arg) && arg.length === 2) return 'blob:https://muse.ai/mse-stream';
      return ''; // fetch(blob:) thất bại
    },
    waitForTimeout: async () => { await new Promise((r) => setTimeout(r, 10)); },
  } as never;

  await muse.send(fakePage, 'Tạo video');
  const onRes = listeners.get('response');
  assert.ok(onRes);
  onRes({
    status: () => 206,
    url: () => 'https://video.fbcdn.net/generated.mp4',
    headers: () => ({ 'content-type': 'video/mp4', 'content-length': '204800' }),
  });

  const res = await waitMuseMedia(fakePage, 'video', {
    stableMs: 15,
    pollMs: 10,
    timeoutMs: 2000,
    skipUsableCheck: true,
  });
  assert.equal(res.type, 'video/mp4');
  assert.deepEqual(res.buf, videoPayload);
});

/** Chạy với đồng hồ giả: `waitForTimeout` của trang giả đẩy giờ đi, không phải chờ thật. */
async function withFakeClock(fn: (wait: (ms: number) => Promise<void>) => Promise<void>) {
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try { await fn(async (ms) => { now += ms; }); } finally { Date.now = real; }
}

test('muse (video): không thấy phản hồi hay bấm lỗi cũng chỉ bấm gửi một lần', () => withFakeClock(async (wait) => {
  for (const clickFails of [false, true]) {
    let clicks = 0;
    let enters = 0;
    const none = { isVisible: async () => false, click: async () => {}, evaluate: async () => '' };
    const input = { isVisible: async () => true, click: async () => {}, fill: async () => {}, evaluate: async (fn: (el: unknown) => unknown) => fn({ tagName: 'TEXTAREA', value: 'Tạo video' }) };
    const send = { isVisible: async () => true, evaluate: async () => false, click: async () => { clicks++; if (clickFails) throw new Error('timeout'); } };
    const fakePage = {
      url: () => 'https://muse.ai/',
      on: () => {},
      locator: (sel: string) => ({
        count: async () => 0,
        allInnerTexts: async () => [],
        first: () => (sel.startsWith('textarea') ? input : sel.startsWith('button[aria-label*="Send"') ? send : none),
      }),
      keyboard: { press: async (key: string) => { if (key === 'Enter') enters++; } },
      evaluate: async () => null,
      waitForTimeout: wait,
    } as never;
    await assert.rejects(muse.send(fakePage, 'Tạo video', { beforeSubmit: async () => {} }), /Không gửi được/);
    assert.equal(clicks, 1);
    assert.equal(enters, 0);
  }
}));

test('attachFiles: trang không nhận lệnh dán thì báo đính kèm hỏng', () => withFakeClock(async (wait) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { attachFiles } = await import('../dist/backend/modules/social/ai/webchat/common.js');
  const image = path.join(os.tmpdir(), `cc-paste-${process.pid}.png`);
  fs.writeFileSync(image, 'png');
  const globals = globalThis as any;
  const before = [globals.DataTransfer, globals.ClipboardEvent];
  globals.DataTransfer = class { items = { add: () => {} }; };
  globals.ClipboardEvent = class { defaultPrevented = false; };
  let handles = false;
  const el = { dispatchEvent: (ev: any) => { ev.defaultPrevented = handles; return !handles; } };
  const fakePage = {
    locator: () => ({
      count: async () => 0,
      first: () => ({ isVisible: async () => false, click: async () => {}, evaluate: async (fn: any, arg: unknown) => fn(el, arg) }),
      last: () => ({ isVisible: async () => false }),
    }),
    keyboard: { press: async () => {} },
    evaluate: async () => null,
    waitForTimeout: wait,
  } as never;
  try {
    assert.equal(await attachFiles(fakePage, [image], { input: 'textarea' }), false);
    handles = true;
    assert.equal(await attachFiles(fakePage, [image], { input: 'textarea' }), true);
  } finally {
    [globals.DataTransfer, globals.ClipboardEvent] = before;
    fs.rmSync(image, { force: true });
  }
}));

test('muse (video): đính kèm hỏng thì không gửi; beforeSubmit chạy ngay trước thao tác gửi', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const image = path.join(os.tmpdir(), `cc-muse-attach-${process.pid}.png`);
  fs.writeFileSync(image, 'png');
  const order: string[] = [];
  const fakePage = {
    url: () => 'https://muse.ai/',
    on: () => {},
    locator: () => ({
      count: async () => 0,
      allInnerTexts: async () => [],
      first: () => ({ isVisible: async () => false, click: async () => {}, evaluate: async () => '', fill: async () => { order.push('fill'); } }),
    }),
    keyboard: { press: async (key: string) => { if (key === 'Enter') order.push('send'); } },
    evaluate: async () => null,
    waitForTimeout: async () => {},
  } as never;
  const beforeSubmit = async () => { order.push('beforeSubmit'); };
  try {
    await assert.rejects(muse.send(fakePage, 'Tạo video', { files: [image], beforeSubmit }), /không đính kèm được/);
    assert.deepEqual(order, []);
    await muse.send(fakePage, 'Tạo video', { beforeSubmit });
    assert.deepEqual(order, ['fill', 'beforeSubmit', 'send']);
  } finally {
    fs.rmSync(image, { force: true });
  }
});
