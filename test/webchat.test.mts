import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAiSettings, applyAiPatch } from '../dist/backend/modules/social/ai/webchat/settings.js';

test('settings AI: mặc định 4 tab mỗi loại, trình duyệt chạy ẩn, viết lại dùng agy', () => {
  const s = readAiSettings({});
  assert.deepEqual(s.tabs, { gemini: 4, muse: 4 });
  assert.equal(s.provider, 'agy');
  assert.equal(s.headless, true);
  assert.equal(s.maxAccounts, 4);
});

test('settings AI: số tài khoản chạy song song kẹp trong 1–12', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiMaxAccounts: 50 });
  assert.equal(readAiSettings(s).maxAccounts, 12);
  applyAiPatch(s, { aiMaxAccounts: 2 });
  for (const [sent, saved] of [[20, 12], [8, 8], [0, 4], ['x', 4]]) {
    applyAiPatch(s, { aiParallel: sent });
    assert.equal(s.aiParallel, saved);
  }
  assert.equal(readAiSettings(s).maxAccounts, 2);
});

test('settings AI: số tab kẹp trong 1–12', () => {
  const s = readAiSettings({ aiTabs: { gemini: 99, muse: 0, chatgpt: '7' } });
  assert.deepEqual(s.tabs, { gemini: 12, muse: 1 });
});

test('settings AI: patch bỏ nhà cung cấp lạ, nhận bool headless', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiProvider: 'bing' });
  assert.equal(s.aiProvider, undefined);
  applyAiPatch(s, { aiProvider: 'muse', browserHeadless: false, aiTabs: { muse: 3 } });
  const r = readAiSettings(s, 'video');
  assert.equal(r.provider, 'muse');
  assert.equal(r.headless, false);
  assert.equal(r.tabs.muse, 3);
});

test('từng tác vụ chọn AI riêng, giữ lựa chọn cũ và cho phép bỏ chọn video', () => {
  const s = { aiProvider: 'gemini', aiUse: { media: { provider: 'muse' }, rewrite: { provider: 'codex' } } };
  assert.equal(readAiSettings(s, 'video').provider, 'muse');
  for (const p of ['research', 'write', 'media', 'tryon', 'rewrite'] as const) {
    assert.equal(readAiSettings({}, p).provider, 'agy');
    const settings = {};
    for (const provider of ['gemini', 'muse', 'codex', 'agy']) {
      applyAiPatch(settings, { aiUse: { [p]: { provider } } });
      assert.equal(readAiSettings(settings, p).provider, provider);
    }
  }
  applyAiPatch(s, { aiUse: { video: { provider: 'gemini' }, rewrite: { provider: 'gemini' } } });
  assert.equal(readAiSettings(s, 'video').provider, 'gemini');
  assert.equal(readAiSettings(s, 'rewrite').provider, 'gemini');
  assert.equal(readAiSettings(s, 'media').provider, 'muse');
  applyAiPatch(s, { aiUse: { video: { provider: '' } } });
  assert.equal(readAiSettings(s, 'video').provider, '');
});

const { getPacks, listPlatforms } = await import('../dist/backend/modules/social/platforms/ops.js');

test('pack AI: Gemini/Muse có miền cookie và cookie bắt buộc', () => {
  const packs = getPacks();
  assert.equal(packs.chatgpt, undefined);
  assert.equal(packs.gemini.cookieDomain, '.google.com');
  assert.equal(packs.muse.cookieDomain, '.muse.ai');
  for (const p of ['gemini', 'muse']) {
    assert.match(packs[p].loginUrl, /^https:\/\//);
    assert.ok(packs[p].requiredCookies.length > 0, `${p} cần cookie bắt buộc để đăng nhập trực tiếp biết khi nào xong`);
  }
  const names = listPlatforms().map((p: { platform: string }) => p.platform);
  for (const p of ['gemini', 'muse']) assert.ok(names.includes(p), p);
});

const { rewriteMany, rewriteSimilarity } = await import('../dist/backend/modules/social/ai/webchat/rewrite.js');
const { buildPrompt, keepsFacts } = await import('../dist/backend/modules/social/ai/webchat/prompt.js');
const { RateLimitError } = await import('../dist/backend/modules/social/ai/webchat/types.js');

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

test('rewriteMany: chờ lưu từng bản, dừng trước nhóm tiếp theo', async () => {
  const saved: string[] = [];
  let calls = 0;
  const out = await rewriteMany(jobs(5), {
    ask: async prompt => {
      assert.equal(calls, saved.length);
      const job = jobs(5)[calls++];
      assert.equal(prompt, buildPrompt(job.text, calls - 1));
      return calls === 1 ? job.text + ' nhé!' : 'Mời liên hệ ngay 0901234567';
    },
    onResult: async o => { await Promise.resolve(); saved.push(o.key); },
    shouldStop: () => saved.length === 2,
  });
  assert.deepEqual(saved, ['g0', 'g1']);
  assert.equal(calls, 2);
  assert.ok(out.every(o => o.ok));
});

test('rewriteMany: chạy song song có giới hạn, giữ thứ tự và vẫn chặn bản trùng', async () => {
  let active = 0, peak = 0;
  const out = await rewriteMany(jobs(6), {
    concurrency: 4,
    ask: async () => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return 'Mời liên hệ ngay 0901234567';
    },
  });
  assert.equal(peak, 4);
  assert.deepEqual(out.map(o => o.key), jobs(6).map(j => j.key));
  assert.equal(out.filter(o => o.ok && !o.note).length, 1);
});

test('rewriteMany: từ chối rỗng, sai số, lỗi riêng và tiếp tục nhóm sau', async () => {
  const out = await rewriteMany(jobs(4), { ask: async prompt => {
    if (prompt.includes('số 0')) return '';
    if (prompt.includes('số 1')) return 'Gọi ngay 0900000000';
    if (prompt.includes('số 2')) throw new Error('lỗi');
    return 'Gọi số 0901234567 ngay!';
  } });
  assert.deepEqual(out.map(o => o.ok), [false, false, false, true]);
});

test('rewriteMany: hết hạn mức chỉ gọi một lần và ghi lỗi cho các nhóm còn lại', async () => {
  let calls = 0;
  const out = await rewriteMany(jobs(3), { ask: async () => {
    calls++;
    throw new RateLimitError('hết hạn mức');
  } });
  assert.equal(calls, 1);
  assert.equal(out.length, 3);
  assert.ok(out.every(o => !o.ok && o.error === 'hết hạn mức'));
});

const { driverFor } = await import('../dist/backend/modules/social/ai/webchat/index.js');

test('driverFor: chọn đúng trang theo nhà cung cấp, lạ thì ném lỗi', () => {
  assert.throws(() => driverFor('chatgpt' as never), /chatgpt/);
  assert.match(driverFor('gemini').url, /gemini\.google\.com/);
  assert.match(driverFor('muse').url, /muse\.ai/);
  assert.throws(() => driverFor('bing' as never), /bing/);
});

const { postText, MAX_BACKGROUND_CHARS } = await import('../dist/backend/modules/social/social/post-text.js');

const ok = (text: string) => ({ text, provider: 'chatgpt', at: 'x', status: 'ok' as const });
const bad = { text: '', provider: 'chatgpt', at: 'x', status: 'failed' as const, error: 'lỗi' };

test('post-text: lỗi hoặc thiếu bản viết lại thì đăng bản gốc', () => {
  assert.equal(postText(ok('mới'), 'gốc', 'status'), 'mới');
  assert.equal(postText(bad, 'gốc', 'status'), 'gốc');
  assert.equal(postText(undefined, 'gốc', 'status'), 'gốc');
});

test('post-text: nền màu dùng bản gốc khi bản viết lại quá 130 ký tự', () => {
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

test('muse: phiên rớt sau khi mở trang thì send báo hết phiên thay cho timeout ô nhập, chưa bấm gửi', async () => {
  const run = async (dropsSession: boolean) => {
    let loggedOut = false;
    let submitted = false;
    const fakePage = {
      url: () => 'https://muse.ai/',
      title: async () => 'Muse',
      evaluate: async (_fn: unknown, arg: unknown) => Array.isArray(arg) && String(arg[0]).includes('native-auth-access-pane') && loggedOut,
      locator: () => ({
        allInnerTexts: async () => [],
        first: () => ({
          fill: async () => { loggedOut = dropsSession; throw new Error('locator.fill: Timeout 30000ms exceeded.'); },
        }),
      }),
    } as never;
    await assert.rejects(
      () => museDriver.send(fakePage, 'Tạo video test', { beforeSubmit: async () => { submitted = true; } }),
      dropsSession ? /chưa đăng nhập Muse/i : /locator\.fill/,
    );
    assert.equal(submitted, false);
  };

  await run(true);
  await run(false); // còn đăng nhập: giữ nguyên lỗi gốc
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

// Lịch sử thread tải trễ và vòng quay tải ảnh không phải bằng chứng Muse đã nhận tin.
test('muse (video): tin cũ tải trễ hoặc trang đang bận mà ô nhập còn nguyên thì báo chưa gửi được', () => withFakeClock(async (wait) => {
  for (const signal of ['history', 'busy']) {
    let clicked = false;
    const input = { isVisible: async () => true, click: async () => {}, fill: async () => {}, evaluate: async (fn: (el: unknown) => unknown) => fn({ tagName: 'TEXTAREA', value: 'Tạo video' }) };
    const send = { isVisible: async () => true, evaluate: async () => false, click: async () => { clicked = true; } };
    const none = { isVisible: async () => false, click: async () => {}, evaluate: async () => '' };
    const page = {
      url: () => 'https://muse.ai/',
      on: () => {},
      locator: (sel: string) => ({ first: () => (sel.startsWith('textarea') ? input : sel.startsWith('button[aria-label*="Send"') ? send : none) }),
      keyboard: { press: async () => {} },
      evaluate: async (_fn: unknown, arg: unknown) => {
        if (arg === "[data-message-role='assistant']") return clicked && signal === 'history' ? 6 : 0;
        if (Array.isArray(arg)) return clicked && signal === 'busy';
        return null;
      },
      waitForTimeout: wait,
    } as never;
    await assert.rejects(muse.send(page, 'Tạo video', { beforeSubmit: async () => {} }), /Không gửi được/, signal);
  }
}));

test('muse: newChat chờ lịch sử thread tải xong, thread trống thì không chờ mãi', () => withFakeClock(async (wait) => {
  for (const total of [6, 0]) {
    const start = Date.now();
    let shown = 0;
    const page = {
      url: () => 'https://muse.ai/',
      title: async () => 'Muse',
      goto: async () => {},
      locator: () => ({ allInnerTexts: async () => [], first: () => ({ waitFor: async () => {}, isVisible: async () => false }) }),
      evaluate: async (_fn: unknown, arg: unknown) => {
        if (arg !== "[data-message-role='assistant']") return false;
        shown = Date.now() - start >= 900 ? total : 0;
        return shown;
      },
      waitForTimeout: wait,
    } as never;
    await muse.newChat(page);
    assert.equal(shown, total);
    assert.ok(Date.now() - start <= 6000);
  }
}));

test('muse: newChat vào thẳng thread trống, không dồn vào thread chính (trang không còn nút New chat)', () => withFakeClock(async (wait) => {
  const visited: string[] = [];
  const page = {
    url: () => visited.at(-1) ?? '',
    title: async () => 'Muse',
    goto: async (url: string) => { visited.push(url); },
    locator: () => ({ allInnerTexts: async () => [], first: () => ({ waitFor: async () => {}, isVisible: async () => false }) }),
    evaluate: async (_fn: unknown, arg: unknown) => (arg === "[data-message-role='assistant']" ? 0 : false),
    waitForTimeout: wait,
  } as never;
  await muse.newChat(page);
  assert.deepEqual(visited, ['https://muse.ai/thread/new']);
}));

test('attachFiles: trang không nhận lệnh dán thì báo đính kèm hỏng',() => withFakeClock(async (wait) => {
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
    title: async () => 'Muse',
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

test('5 văn phong và độ tương đồng bỏ qua dấu câu, giá, URL', () => {
  assert.equal(new Set(jobs(5).map((_, i) => buildPrompt('Bài mẫu', i))).size, 5);
  assert.equal(rewriteSimilarity('Sổ tay, bìa xanh 45.000đ https://example.com', 'SỔ TAY BÌA XANH!'), 1);
  assert.equal(rewriteSimilarity('Sổ tay 45.000đ', 'Giấy trắng 45.000đ'), 0);
});

test('trùng bản trước thì đổi prompt và chỉ lưu bản mới hợp lệ', async () => {
  const prompts: string[] = [];
  const saved: string[] = [];
  const out = await rewriteMany(jobs(2), {
    ask: async p => {
      prompts.push(p);
      return prompts.length < 3 ? 'Mời bạn gọi 0901234567 ngay' : 'Liên hệ số 0901234567 nhé!';
    },
    onResult: o => { saved.push(o.key); },
  });
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /quá giống/);
  assert.deepEqual(saved, ['g0','g1']);
  assert.ok(out.every(o => o.ok));
});

test('chạy tiếp so với bản đã lưu, tối đa 2 lần thử lại, tạm dừng không ghi lỗi', async () => {
  const text = 'Gọi ngay hôm nay 0901234567';
  const previous = { old: { status: 'ok', text } };
  let calls = 0;
  const ask = async () => { calls++; return text; };
  const out = await rewriteMany(jobs(1), { previous, ask });
  assert.equal(calls, 3);
  assert.ok(out[0].ok && out[0].note);   // hết lượt thử thì dùng bản ít giống nhất, không trả về bài gốc
  calls = 0;
  assert.deepEqual(await rewriteMany(jobs(1), { previous, ask, shouldStop: () => calls > 0 }), []);
  assert.equal(calls, 1);
});

for (const id of ['gemini'] as const) {
  test(`${id} (video): đánh dấu ngay trước khi gửi, không gửi lại khi mất kết nối`, async () => {
    const order: string[] = [];
    const button = {
      first: () => button,
      count: async () => 0,
      fill: async () => { order.push('fill'); },
      isVisible: async () => true,
      evaluate: async () => false,
      click: async () => { order.push('send'); throw new Error('lost connection'); },
    };
    const page = {
      url: () => 'about:blank',
      locator: () => button,
      evaluate: async () => null,
    } as never;
    const beforeSubmit = async () => { order.push('beforeSubmit'); };
    await assert.rejects(driverFor(id).send(page, 'Tạo video', { beforeSubmit }), /lost connection/);
    assert.deepEqual(order, ['fill', 'beforeSubmit', 'send']);
    order.length = 0;
    await assert.rejects(driverFor(id).send(page, 'Tạo video', {
      beforeSubmit: async () => { throw new Error('cancelled'); },
    }), /cancelled/);
    assert.deepEqual(order, ['fill']);
  });
}

// Trang giả chạy thật hàm dò DOM của waitMuseMedia trên danh sách thẻ <video> dựng sẵn.
function museVideoPage(videos: { src: string; avatar?: boolean }[]) {
  const listeners: ((res: unknown) => void)[] = [];
  const nodes = videos.map((v) => ({
    currentSrc: v.src,
    closest: (sel: string) => (v.avatar && sel.includes('data-hatch-media-owner') ? {} : null),
  }));
  const fetched: string[] = [];
  const page = (wait: (ms: number) => Promise<void>) => ({
    url: () => 'https://muse.ai/',
    on: (_ev: string, fn: (res: unknown) => void) => { listeners.push(fn); },
    locator: () => ({ allInnerTexts: async () => [], first: () => ({ fill: async () => {} }) }),
    keyboard: { press: async () => {} },
    context: () => ({
      request: {
        get: async (u: string) => {
          fetched.push(u);
          return { ok: () => u.startsWith('https://'), headers: () => ({ 'content-type': 'video/mp4' }), body: async () => Buffer.alloc(2048, 1) };
        },
      },
    }),
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      if (!arg) return [];
      if (!Array.isArray(arg) || arg.length !== 2) return ''; // fetch(blob:) thất bại
      const before = (globalThis as any).document;
      (globalThis as any).document = { querySelectorAll: (q: string) => (q === 'video' ? nodes : []) };
      try { return fn(arg); } finally { (globalThis as any).document = before; }
    },
    waitForTimeout: wait,
  }) as never;
  const respond = (url: string) => listeners.forEach((fn) => fn({ status: () => 200, url: () => url, headers: () => ({ 'content-type': 'video/mp4' }) }));
  return { page, respond, fetched };
}
const museWait = { stableMs: 15, pollMs: 10, timeoutMs: 200, skipUsableCheck: true };

test('muse (video): bỏ qua clip linh vật (thẻ avatar hoặc /videos/avatars/), lấy video trả lời', () => withFakeClock(async (wait) => {
  const result = 'https://cdn.muse.ai/result.mp4';
  for (const mascot of [{ src: 'blob:https://muse.ai/mascot', avatar: true }, { src: 'https://muse.ai/videos/avatars/hatch_working.mp4' }]) {
    const fake = museVideoPage([{ src: result }, mascot]);
    const page = fake.page(wait);
    await muse.send(page, 'Tạo video');
    await waitMuseMedia(page, 'video', museWait);
    assert.deepEqual(fake.fetched, [result]);
  }
}));

test('muse (video): video chỉ thấy qua mạng, không hiện trên trang thì không nhận', () => withFakeClock(async (wait) => {
  const fake = museVideoPage([]);
  const page = fake.page(wait);
  await muse.send(page, 'Tạo video');
  fake.respond('https://video.fbcdn.net/khac.mp4');
  await assert.rejects(waitMuseMedia(page, 'video', museWait), /kịp/);
  assert.deepEqual(fake.fetched, []);
}));

test('muse (video): không dùng clip linh vật bắt từ mạng làm bản dự phòng', () => withFakeClock(async (wait) => {
  const fake = museVideoPage([{ src: 'blob:https://muse.ai/mse-stream' }]);
  const page = fake.page(wait);
  await muse.send(page, 'Tạo video');
  fake.respond('https://muse.ai/videos/avatars/hatch_connecting.mp4');
  await assert.rejects(waitMuseMedia(page, 'video', museWait), /không tải được video/);
}));

// Trang giả theo DOM thật của Muse: câu trả lời chỉ mang data-message-role, lúc đang gõ có chỉ báo riêng.
function museChatPage(replies: string[], opts: { typing?: boolean } = {}) {
  const REAL = "[data-message-role='assistant']";
  let sent = false;
  return (wait: (ms: number) => Promise<void>) => ({
    url: () => 'https://muse.ai/thread/new',
    title: async () => 'Muse',
    on: () => {},
    locator: () => ({ allInnerTexts: async () => [], first: () => ({ fill: async () => {} }) }),
    keyboard: { press: async () => { sent = true; } },
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      if (!arg) return [];
      if (typeof arg === 'string') {
        const before = (globalThis as any).document;
        const nodes = sent ? replies.map(() => ({ getAttribute: () => null, closest: () => null })) : [];
        (globalThis as any).document = { querySelectorAll: (q: string) => (q === REAL ? nodes : []) };
        try { return fn(arg); } finally { (globalThis as any).document = before; }
      }
      if (Array.isArray(arg)) {
        if (arg[0] === 'video') return '';
        return !!opts.typing && String(arg[0]).includes('hatch-chat-typing-indicator');
      }
      const root = String((arg as { rootSelector?: string }).rootSelector || '');
      return { fullText: root.startsWith(REAL) ? replies.at(-1) : '', codeBlocks: [] };
    },
    waitForTimeout: wait,
  }) as never;
}
const museChatWait = { stableMs: 15, pollMs: 10, timeoutMs: 400, textOnlyGraceMs: 50 };

test('muse (video): Muse từ chối bằng chữ thì báo ngay kèm lời Muse', () => withFakeClock(async (wait) => {
  const refusal = 'Mình chưa tạo được video này — tính năng tạo video hiện không khả dụng cho tài khoản ở khu vực của bạn.';
  const page = museChatPage([refusal])(wait);
  await muse.send(page, 'Tạo video');
  await assert.rejects(waitMuseMedia(page, 'video', museChatWait), /trả lời bằng chữ.*không khả dụng/);
}));

test('muse (video): tin báo đang tạo không bị coi là thất bại, hết giờ thì kèm tin đó', () => withFakeClock(async (wait) => {
  const progress = 'Đang tạo video 9:16 khoảng 30 giây theo đúng 16 shot của bạn.';
  const page = museChatPage([progress])(wait);
  await muse.send(page, 'Tạo video');
  await assert.rejects(waitMuseMedia(page, 'video', museChatWait), /kịp.*Đang tạo video 9:16/);
}));

test('muse (video): đang gõ thì chưa đọc lời từ chối', () => withFakeClock(async (wait) => {
  const page = museChatPage(['Mình không thể tạo video này.'], { typing: true })(wait);
  await muse.send(page, 'Tạo video');
  await assert.rejects(waitMuseMedia(page, 'video', museChatWait), /kịp/);
}));

test('muse (ảnh): không lấy ảnh mình vừa đính kèm trong tin của người dùng', () => withFakeClock(async (wait) => {
  const mine = { currentSrc: 'https://cdn.muse.ai/storyboard.png', complete: true, naturalWidth: 1024, naturalHeight: 1024, closest: (sel: string) => (sel.includes("data-message-role='user'") ? {} : null) };
  const page = {
    url: () => 'https://muse.ai/',
    on: () => {},
    locator: () => ({ allInnerTexts: async () => [], first: () => ({ fill: async () => {} }) }),
    keyboard: { press: async () => {} },
    context: () => ({ request: { get: async () => ({ ok: () => true, headers: () => ({ 'content-type': 'image/png' }), body: async () => Buffer.alloc(2048, 1) }) } }),
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      if (!Array.isArray(arg)) return [];
      const before = (globalThis as any).document;
      (globalThis as any).document = { querySelectorAll: (q: string) => (q === 'img' ? [mine] : []) };
      try { return fn(arg); } finally { (globalThis as any).document = before; }
    },
    waitForTimeout: wait,
  } as never;
  await muse.send(page, 'Tạo ảnh');
  await assert.rejects(waitMuseMedia(page, 'image', museWait), /kịp/);
}));

// Video trong chat Muse chỉ là ảnh bìa: URL video xuất hiện sau khi bấm thẻ.
function museCardPage(cards: { id: string; beforeAsk?: boolean }[]) {
  const clicked: string[] = [];
  let sent = false;
  const nodes = () => (sent ? cards : cards.filter((c) => c.beforeAsk)).map((c) => ({
    beforeAsk: c.beforeAsk,
    getAttribute: () => null,
    closest: () => ({ getAttribute: () => c.id }),
  }));
  const asked = { compareDocumentPosition: (card: { beforeAsk?: boolean }) => (card.beforeAsk ? 2 : 4) };
  const fetched: string[] = [];
  // Trình phát vừa mở có nút "Tạm dừng": không được coi là Muse còn đang trả lời.
  const pauseButtonMatches = (selector: string) => clicked.length > 0 && selector.split(', ').some((part) => {
    const [want, unless] = [...part.matchAll(/aria-label\*="([^"]+)"/g)].map((m) => m[1].toLowerCase());
    return !!want && 'tạm dừng'.includes(want) && !(unless && 'tạm dừng'.includes(unless));
  });
  const page = (wait: (ms: number) => Promise<void>) => ({
    url: () => 'https://muse.ai/',
    title: async () => 'Muse',
    on: () => {},
    locator: (sel: string) => ({
      allInnerTexts: async () => [],
      first: () => ({
        fill: async () => {},
        click: async () => { const id = /data-message-id="([^"]+)"/.exec(sel)?.[1]; if (id) clicked.push(id); },
      }),
    }),
    keyboard: { press: async () => { sent = true; } },
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      if (typeof arg === 'string' && arg.startsWith('blob:')) {
        fetched.push(arg);
        return `data:video/mp4;base64,${Buffer.alloc(2048, 1).toString('base64')}`;
      }
      if (Array.isArray(arg) && arg[0] !== 'video') return pauseButtonMatches(String(arg[0]));
      if (arg && !Array.isArray(arg)) return '';
      const before = (globalThis as any).document;
      const viewer = clicked.length ? { getAttribute: () => `blob:https://muse.ai/${clicked[0]}` } : null;
      (globalThis as any).document = {
        querySelector: (q: string) => (q.includes('data-hatch-media-lightbox') ? viewer : null),
        querySelectorAll: (q: string) => (q.includes('data-hatch-video-wrapper') ? nodes() : q === "[data-message-role='user']" && sent ? [asked] : []),
      };
      try { return fn(arg); } finally { (globalThis as any).document = before; }
    },
    waitForTimeout: wait,
  }) as never;
  return { page, clicked, fetched };
}

test('muse (video): bấm thẻ video mới để lấy URL, bỏ qua video cũ trong thread', () => withFakeClock(async (wait) => {
  // old: đã có lúc gửi. late: lịch sử tải muộn, nằm trên tin vừa gửi.
  const cards = [{ id: 'old', beforeAsk: true }, { id: 'new' }];
  const fake = museCardPage(cards);
  const page = fake.page(wait);
  await muse.send(page, 'Tạo video');
  cards.splice(1, 0, { id: 'late', beforeAsk: true });
  const media = await waitMuseMedia(page, 'video', { ...museWait, skipUsableCheck: false });
  assert.equal(media.type, 'video/mp4');
  assert.deepEqual(fake.clicked, ['new']);
  assert.deepEqual(fake.fetched, ['blob:https://muse.ai/new']);
}));

const { gemini: geminiDriver } = await import('../dist/backend/modules/social/ai/webchat/gemini.js');

// Gemini đăng xuất không đổi URL và vẫn có ô nhập (chế độ khách): chỉ nút đăng nhập cho biết.
const geminiPage = (state: { loggedOut: boolean }, fill: () => Promise<void> = async () => {}) => ({
  url: () => 'https://gemini.google.com/app',
  title: async () => 'Google Gemini',
  goto: async () => {},
  evaluate: async (_fn: unknown, arg: unknown) => Array.isArray(arg) && String(arg[0]).includes('mavatar-sign-in-button') && state.loggedOut,
  locator: () => ({
    count: async () => 0,
    allInnerTexts: async () => [],
    first: () => ({ waitFor: async () => {}, fill }),
  }),
}) as never;

test('gemini: chế độ khách (URL không đổi, vẫn có ô nhập) được báo là chưa đăng nhập', async () => {
  await assert.rejects(geminiDriver.newChat(geminiPage({ loggedOut: true })), /chưa đăng nhập Gemini/);
  await geminiDriver.newChat(geminiPage({ loggedOut: false }));
});

test('gemini: phiên rớt lúc gửi thì báo hết phiên, chưa bấm gửi; còn đăng nhập thì giữ lỗi gốc', async () => {
  const run = async (dropsSession: boolean) => {
    const state = { loggedOut: false };
    let submitted = false;
    const page = geminiPage(state, async () => { state.loggedOut = dropsSession; throw new Error('locator.fill: Timeout 30000ms exceeded.'); });
    await assert.rejects(
      geminiDriver.send(page, 'Xin chào', { beforeSubmit: async () => { submitted = true; } }),
      dropsSession ? /chưa đăng nhập Gemini/ : /locator\.fill/,
    );
    assert.equal(submitted, false);
  };
  await run(true);
  await run(false);
});
