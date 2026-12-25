import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { DEFAULT_INSPECTOR_SETTINGS, type Diagnostic, type ModelCallSummary, type PromptSegment, type TraceDetail } from '../shared/ai-inspector.ts';

// Run after build:frontend. All requests stay inside the browser fixture; every value below is fake.
// SMOKE_SHOTS=<dir> also writes screenshots.
const shots = process.env.SMOKE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

const now = Date.UTC(2026, 11, 25, 3, 0, 0);
const call = (id: string, sequence: number, over: Partial<ModelCallSummary> = {}): ModelCallSummary => ({
  id, traceId: 't1', parentCallId: null, sequence, attemptNumber: 1, purpose: 'reply', provider: 'RevidAPI', model: 'model-gia-1', status: 'ok', error: null,
  startedAt: now, completedAt: now + 1800, durationMs: 1800, inputTokens: 900, outputTokens: 120, cachedTokens: null, totalTokens: 1020,
  usageSource: 'provider', captureBoundary: 'revidapi-kenh-chat-body', estimatedCost: null, ...over,
});
const segment = (id: string, sequence: number, over: Partial<PromptSegment>): PromptSegment => ({
  id, callId: 'c2', sequence, role: 'system', category: 'persona', sourceType: 'chat-hub.config.persona', sourceReference: 'vai_tro', promptVersionId: null,
  content: 'Vai trò GIẢ: em là trợ lý của Vườn Thử Nghiệm, xưng em.', tokenCount: 120, tokenCountSource: 'estimated', included: true,
  exclusionReason: null, truncated: false, originalLength: 60, finalLength: 60, metadata: {}, ...over,
});
const segments = [
  segment('s1', 1, {}),
  segment('s2', 2, { category: 'rag', sourceType: 'chat-hub.rag', sourceReference: 'bang-gia-gia-lap.txt', role: null, tokenCount: 640, content: 'Bảng giá GIẢ. '.repeat(120), truncated: true, originalLength: 5000, finalLength: 1680 }),
  segment('s3', 3, { category: 'history', sourceType: 'chat-hub.history', included: false, exclusionReason: 'Vượt giới hạn 6 tin', tokenCount: null }),
  segment('s4', 4, { category: 'user_message', sourceType: 'chat.message', role: 'user', tokenCount: 14, content: 'KHÁCH GIẢ: cây này giá bao nhiêu? ' + 'x'.repeat(300) }),
];
const diagnostic: Diagnostic = {
  id: 'd1', ruleId: 'PROMPT_005', severity: 'warning', title: 'Đoạn tài liệu bị cắt', description: 'Một đoạn tài liệu dài bị cắt trước khi gửi.', evidence: '5000 ký tự còn 1680',
  relatedSegmentIds: ['s2'], callId: 'c2', suggestion: 'Chia tài liệu thành đoạn ngắn hơn.', confidence: 'high', target: { tab: 'knowledge', path: '/inbox/documents' },
};
const trace: TraceDetail = {
  id: 't1', correlationId: 'corr-gia-1', botId: 'chat-hub', source: 'chat-hub.reply', executionType: 'reply', outcome: 'ai', status: 'completed', channel: 'zalo', conversationId: 'zalo:gia-1',
  incomingMessageId: 1, outgoingMessageId: 2, startedAt: now, completedAt: now + 2400, durationMs: 2400, provider: 'RevidAPI', model: 'model-gia-1', inputTokens: 900, outputTokens: 120,
  cachedTokens: null, totalTokens: 1020, usageSource: 'provider', estimatedCost: null, currency: null, callCount: 2, retryCount: 1, toolCount: 1, warningCount: 1, errorCount: 0,
  promptVersion: null, captureLevel: 'redacted', errorSummary: null, expiresAt: now + 3650 * 86_400_000, redacted: true, truncated: true,
  calls: [call('c1', 1, { status: 'error', error: 'timeout giả', totalTokens: null, inputTokens: null, outputTokens: null, usageSource: 'unknown' }), call('c2', 2, { attemptNumber: 2 })],
  timeline: [
    { id: 'a', name: 'rag', label: 'Tìm tài liệu', startMs: 0, durationMs: 420, status: 'ok' },
    { id: 'b', name: 'erp', label: 'Đọc Kho (song song)', startMs: 40, durationMs: 300, status: 'ok' },
    { id: 'c', name: 'model', label: 'Gọi model', startMs: 450, durationMs: 1900, status: 'ok' },
  ],
  retrieval: [{
    originalQuery: 'cây này giá bao nhiêu', searchQuery: 'giá cây', rewrittenKeywords: ['bảng giá'], method: 'keyword', topK: 4, durationMs: 40, error: null,
    chunks: [
      { source: 'bang-gia-gia-lap.txt', chunkId: '1', content: 'Cây thử A: 100.000đ', score: 3.2, scoreType: 'bm25', rank: 1, strong: true, included: true, exclusionReason: null, tokenCount: 20, truncated: false },
      { source: 'very-long-document-name-without-spaces-for-testing-line-wrapping-in-the-narrow-sidebar.txt', chunkId: '2', content: null, score: null, scoreType: null, rank: 2, strong: false, included: false, exclusionReason: 'Điểm thấp', tokenCount: null, truncated: false },
    ],
  }],
  external: [{ source: 'Kho', operation: 'findProducts', at: now, mode: 'synced', lastSyncedAt: null, recordCount: 1, records: [{ name: 'Cây thử A', price: 100000 }], fields: ['name', 'price'], includedText: 'Cây thử A — 100000', durationMs: 12, status: 'ok', error: null, tokenCount: null }],
  memory: { summary: null, customerMemory: { 'Ghi chú': 'khách giả' }, customerProfile: null, messagesBefore: 9, messagesAfter: 6, budget: '6 tin, 500 ký tự mỗi tin', history: [{ role: 'customer', text: 'Chào shop (giả)', sentAt: now, included: true, exclusionReason: null, truncated: false }] },
  tools: [{ id: 'tool1', name: 'tra_kho', description: 'Công cụ giả', arguments: { code: 'A' }, parentCallId: 'c2', nextCallId: null, requested: true, accepted: true, executed: false, status: 'rejected', validation: 'Thiếu tham số', durationMs: null, result: null, error: 'Bị từ chối (giả)', retryCount: 0 }],
  diagnostics: [diagnostic], postProcessed: 'Dạ cây thử A giá 100.000đ ạ.', finalMessage: 'Dạ cây thử A giá 100.000đ ạ.', notes: ['Dữ liệu giả cho smoke test.'],
};
const request = {
  cau: 'cây này giá bao nhiêu', doan: ['Cây thử A: 100.000đ'], vai_tro: 'Vai trò GIẢ. ' + 'y'.repeat(900), lich_su: [{ role: 'user', content: 'Chào shop (giả)' }],
  image: ['https://anh.example.test/cay.jpg'], model: 'model-gia-1', max_tokens: 800,
};
const metadataTrace: TraceDetail = { ...trace, id: 't2', captureLevel: 'metadata', redacted: false, truncated: false, outcome: 'quick_answer', calls: [], callCount: 0, diagnostics: [], timeline: [], retrieval: [], external: [], memory: null, tools: [] };
const preview = { mode: 'preview', request, segments, response: null, mock: false, inputTokens: null, outputTokens: null, usageSource: 'unknown', durationMs: null, estimatedCost: null, diagnostics: [], notes: ['Không có lịch sử hội thoại thật (dữ liệu giả).'] };
const stats = { traces: 2, calls: 2, totalTokens: 1020, estimatedCost: null, currency: null, averageLatencyMs: 2400, p95LatencyMs: null, errorRate: 0, retryRate: 0.5, tracesWithWarnings: 1, tokensByCategory: [{ category: 'rag', tokens: 640 }, { category: 'persona', tokens: 120 }], storageBytes: 2048 };

const scope = { id: 'chat-hub.persona', label: 'Chỉ dẫn bot Kênh Chat (giả)', botId: 'chat-hub', description: 'Mô tả giả.', liveContent: 'Vai trò đang chạy (giả)', liveFingerprint: 'a'.repeat(64), currentVersionId: 'pv1', previewable: true, maxLength: 3000 };
const version = (id: string, n: number, status: 'draft' | 'published', content: string) => ({ id, scope: scope.id, version: n, content, changeSummary: `Bản giả ${n}`, status, parentVersionId: n > 1 ? 'pv1' : null, createdAt: now, createdBy: 'máy này', publishedAt: status === 'published' ? now : null, fingerprint: String(n).repeat(64) });
const versions = [version('pv2', 2, 'draft', 'Vai trò nháp (giả)'), version('pv1', 1, 'published', 'Vai trò đang chạy (giả)')];
const draft = { scope: scope.id, message: 'Cây thử A giá sao?', persona: 'Vai trò đang chạy (giả)', businessProfile: null, history: [], historyLimit: 6, passages: [], memory: {}, senderName: 'Khách thử', channel: 'web', model: 'model-gia-1', maxTokens: 800, temperature: null, toolResults: {} };
const testCase = { id: 'tc1', name: 'Hỏi giá (giả)', description: '', input: draft, expectedBehavior: '', mockResponse: null, mockToolCalls: [], assertions: [{ type: 'contains', target: 'prompt', value: 'giá' }], tags: ['mẫu'] };
const testRun = { id: 'run1', at: now, scope: scope.id, versionId: null, versionLabel: 'Theo test case', mode: 'mock', summary: { PASS: 1, FAIL: 0, SKIPPED: 0, BLOCKED: 0 }, results: [{ caseId: 'tc1', caseName: testCase.name, status: 'PASS', durationMs: 3, checks: [{ assertion: testCase.assertions[0], status: 'PASS', expected: 'contains giá', actual: 'có', evidence: 'giá (giả)' }] }] };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 820 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  const injected = new Set<string>(); // paths we answer with HTTP 500 on purpose
  const seen: { method: string; url: string; body: unknown }[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(m.text().includes('500') && /failed-once|ai-inspector\/(traces\?|messages\/6\/)/.test(m.location().url))) errors.push(`${m.text()} ${m.location().url}`); });
  const messages = [
    { id: 1, role: 'customer', text: 'KHÁCH GIẢ: cây này giá bao nhiêu?', sent_at: now },
    ...Array.from({ length: 14 }, (_, i) => ({ id: 100 + i, role: 'customer', text: `Tin đệm giả số ${i + 1}`, sent_at: now })),
    { id: 2, role: 'bot', text: 'Dạ cây thử A giá 100.000đ ạ.', sent_at: now, source: 'bang-gia-gia-lap.txt' },
    { id: 4, role: 'bot', text: 'Câu hỏi nhanh giả (không có trace)', sent_at: now },
    { id: 6, role: 'bot', text: 'Câu giả để thử lỗi và thử lại', sent_at: now },
  ];
  const conversation = { key: 'zalo:gia-1', channel: 'zalo', contact_id: 'gia-1', name: 'Khách Giả', unread_count: 0, last_message: 'giả', updated_at: now, human_takeover_until: 0, tags: [] };
  const config = { enabled: true, apiKey: '', model: 'deepseek-v4-flash', persona: 'Vai trò đã lưu (giả)', maxOutputTokens: 800, activeHours: '', afterHoursReply: '', onErrorReply: '', ownerCode: '000000', zalo: { replyInGroups: false, mentionName: '' }, zaloOA: {}, facebook: { verifyToken: 'price' }, telegram: { token: '', replyInGroups: false, mentionName: '' }, businessProfile: { name: 'Vườn Thử', industry: 'Cây cảnh', searchKeywords: ['cây', 'chậu'], competitors: [] } };
  let failTraces = false;
  let failMessage = true;
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    const url = new URL(req.url());
    const p = url.pathname;
    if (p.startsWith('/api/ai-inspector') || url.hostname.endsWith('example.test')) seen.push({ method: req.method(), url: req.url(), body: req.postData() ? req.postDataJSON() : null });
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const api = p.replace('/api/ai-inspector', '');
    if (p === '/api/state') return json({ accounts: [], jobs: [], settings: {}, platforms: [], stats: { recent: [] }, bridge: { queued: 0 }, logs: [], posts: [] });
    if (p === '/api/inbox') return json({ items: [], accounts: [] });
    if (p === '/chat-hub/api/status') return json({ config, channels: {}, unreadTotal: 0, documents: [], webhook: {} });
    if (p === '/chat-hub/api/inbox') return json([conversation]);
    if (p === '/chat-hub/api/inbox/messages') return json({ conversation, messages, memory: {} });
    if (api === '/messages/2/traces') return json({ items: [{ ...trace }, { ...metadataTrace }], captureLevel: 'redacted' });
    if (api === '/messages/4/traces') return json({ items: [], captureLevel: 'metadata' });
    if (api === '/messages/6/traces') { if (failMessage) { failMessage = false; return json({ error: 'Lỗi đọc trace (giả)' }, 500); } return json({ items: [], captureLevel: 'off' }); }
    if (api === '/traces/t1') return json(trace);
    if (api === '/traces/t2') return json(metadataTrace);
    if (/^\/calls\/c\d\/segments$/.test(api)) return json({ items: segments });
    if (/^\/calls\/c\d\/request$/.test(api)) return json({ request, parameters: { model: 'model-gia-1', max_tokens: 800 }, captureBoundary: 'revidapi-kenh-chat-body' });
    if (/^\/calls\/c\d\/response$/.test(api)) return json({ response: { raw: { choices: [{ message: { content: 'Dạ cây thử A giá 100.000đ ạ.' } }] }, parsed: 'Dạ cây thử A giá 100.000đ ạ.', finishReason: 'stop', model: 'model-gia-1' }, postProcessed: trace.postProcessed, finalMessage: trace.finalMessage });
    if (api === '/facets') return json({ bots: ['chat-hub'], providers: ['RevidAPI'], models: ['model-gia-1'] });
    if (api === '/stats') return json(url.searchParams.get('search') ? { ...stats, traces: 0, tokensByCategory: [] } : stats);
    if (api === '/traces' && req.method() === 'DELETE') return json({ deleted: 3 });
    if (api === '/traces') {
      if (failTraces) { failTraces = false; return json({ error: 'Không đọc được lịch sử (giả)' }, 500); }
      const items = url.searchParams.get('search') ? [] : [trace, metadataTrace];
      return json({ items, total: items.length ? 45 : 0, page: Number(url.searchParams.get('page')), pageSize: 20 });
    }
    if (api === '/settings') return json({ settings: req.method() === 'PUT' ? req.postDataJSON() : DEFAULT_INSPECTOR_SETTINGS, storageBytes: 5_242_880, traceCount: 12 });
    if (api === '/preview') return json(preview);
    if (api === '/traces/t1/suggestions') return json({ items: [{ id: 'sug1', title: 'Gộp đoạn kiến thức trùng (giả)', evidence: '2 đoạn giống nhau', relatedSegmentIds: ['s2'], currentTokens: 640, savingTokens: null, impact: 'Ít token hơn', testRecommendation: 'Xem trước Prompt' }] });
    if (api === '/scopes') return json({ items: [scope] });
    if (api === '/scopes/chat-hub.persona/versions') return json({ items: versions });
    if (api === '/playground/draft') return json({ draft, notes: ['Bản nháp dữ liệu giả.'] });
    if (api === '/playground/run') {
      const mode = (req.postDataJSON() as { mode: string }).mode;
      return json({ ...preview, mode, mock: mode === 'mock', response: mode === 'preview' ? null : '[MOCK] Phản hồi giả lập' });
    }
    if (api === '/tests') return json({ items: [testCase] });
    if (api === '/tests/runs') return json({ items: [] });
    if (api === '/tests/run') return json(testRun);
    return json({});
  });

  const drawer = page.locator('dialog[open]');
  const tabNames = ['Tổng quan', 'Chẩn đoán', 'Prompt', 'Messages', 'Request', 'Kiến thức', 'Dữ liệu ngoài', 'Bộ nhớ', 'Công cụ', 'Response', 'Token'];
  const ready: Record<string, RegExp> = {
    'Tổng quan': /chậm nhất/, 'Chẩn đoán': /PROMPT_005/, 'Prompt': /token đã gửi/, 'Messages': /lich_su\[0\]/, 'Request': /máy chủ RevidAPI tự thêm/i, 'Kiến thức': /Bị lọc 1/,
    'Dữ liệu ngoài': /findProducts/, 'Bộ nhớ': /6 tin, 500 ký tự/, 'Công cụ': /tra_kho/, 'Response': /Tin thật sự ghi vào hội thoại/, 'Token': /Theo lần gọi/,
  };
  const panel = page.locator('#inspector-panel');
  const noSideScroll = async (name: string) => assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${name}: nội dung tràn ngang`);
  const openFor = (text: string) => page.locator('[aria-live="polite"] > div').filter({ hasText: text }).getByRole('button', { name: 'Kiểm tra AI' });

  // Chat Hub -> drawer, keyboard and scroll.
  await page.goto('http://localhost/inbox/chat');
  await page.getByRole('button', { name: /Khách Giả/ }).click();
  const opener = openFor('Dạ cây thử A giá');
  await opener.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Kiểm tra AI' }).count(), 3, 'one button per bot message');
  const list = page.locator('[aria-live="polite"]').filter({ hasText: 'Tin đệm giả' });
  const scrollBefore = await list.evaluate((el) => el.scrollTop);
  await opener.click();
  await panel.getByText(ready['Tổng quan']).waitFor();
  await shot(page, '01-drawer-overview');
  for (const name of tabNames) {
    await drawer.getByRole('tab', { name: new RegExp('^' + name) }).click();
    await panel.getByText(ready[name]).first().waitFor();
    await noSideScroll(name);
    await shot(page, `02-tab-${tabNames.indexOf(name)}`);
  }
  // Arrow keys move selection and focus inside the tab list.
  await drawer.getByRole('tab', { name: 'Tổng quan' }).click();
  await page.keyboard.press('ArrowDown');
  assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ''), /Chẩn đoán/);
  await drawer.getByRole('button', { name: 'Xem đoạn prompt' }).click();
  await panel.locator('[data-segment="s2"] [aria-expanded="true"]').waitFor();
  assert.equal(await panel.locator('[aria-expanded="true"]').count(), 1);
  await shot(page, '03-diagnostic-to-segment');
  await panel.getByRole('button', { name: 'Mở tất cả' }).click();
  await panel.getByText('Không gửi cho model: Vượt giới hạn 6 tin').waitFor();
  await panel.getByLabel('Lọc theo role').selectOption('user');
  assert.equal(await panel.locator('[data-segment]').count(), 1);
  await drawer.getByRole('tab', { name: 'Request' }).click();
  await panel.getByLabel('Tìm trong Request', { exact: true }).fill('chào shop');
  await panel.getByText('"Chào shop (giả)"').waitFor();
  assert.ok((await drawer.getByRole('link', { name: /Tải trace/ }).getAttribute('href'))?.endsWith('/traces/t1/export'));
  await drawer.getByRole('button', { name: 'Toàn màn hình' }).click();
  assert.equal(await drawer.evaluate((el) => el.getBoundingClientRect().width), 1366);
  await shot(page, '04-fullscreen');
  await drawer.getByRole('button', { name: 'Thu nhỏ' }).click();
  // Second trace of the same message: metadata only, no model call.
  await drawer.getByLabel('Chọn lượt AI của tin này').selectOption('t2');
  await drawer.getByText('không lưu nội dung', { exact: false }).waitFor();
  await drawer.getByRole('tab', { name: 'Prompt' }).click();
  await panel.getByText('không gọi model', { exact: false }).waitFor();
  await shot(page, '05-metadata-only');
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'detached' });
  assert.ok(await opener.evaluate((el) => el === document.activeElement), 'focus returns to the button that opened the drawer');
  assert.equal(await list.evaluate((el) => el.scrollTop), scrollBefore, 'conversation scroll position is unchanged');

  await openFor('Câu hỏi nhanh giả').click();
  await drawer.getByText('Tin này không có trace').waitFor();
  await shot(page, '06-no-trace');
  await drawer.getByRole('button', { name: 'Đóng' }).click();
  await openFor('thử lỗi và thử lại').click();
  await drawer.getByText('Lỗi đọc trace (giả)').waitFor();
  await drawer.getByRole('button', { name: 'Thử lại' }).click();
  await drawer.getByText('Inspector đang tắt thu thập').waitFor();
  await drawer.getByRole('button', { name: 'Đóng' }).click();

  // Narrow screen: drawer is full width and tabs become a select.
  await page.setViewportSize({ width: 390, height: 780 });
  await openFor('Dạ cây thử A giá').click();
  await panel.getByText(ready['Tổng quan']).waitFor();
  assert.equal(await drawer.evaluate((el) => el.getBoundingClientRect().width), 390);
  await noSideScroll('narrow overview');
  await shot(page, '07-narrow-overview');
  const values = ['overview', 'diagnostics', 'prompt', 'messages', 'request', 'knowledge', 'external', 'memory', 'tools', 'response', 'tokens'];
  for (const [i, value] of values.entries()) {
    await drawer.getByLabel('Mục xem').selectOption(value);
    await panel.getByText(ready[tabNames[i]]).first().waitFor();
    await noSideScroll('narrow ' + value);
    if (['prompt', 'knowledge', 'tokens', 'request'].includes(value)) await shot(page, `08-narrow-${value}`);
  }
  await page.keyboard.press('Escape');

  // Inspector page.
  await page.setViewportSize({ width: 1366, height: 820 });
  failTraces = true;
  await page.goto('http://localhost/ai/inspector');
  await page.getByText('Không đọc được lịch sử (giả)').waitFor();
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await page.getByText('Trang 1/3 · 45 trace').waitFor();
  await page.getByText('Chưa đủ 20 mẫu').waitFor();
  await shot(page, '09-history');
  await page.getByRole('button', { name: 'Trang sau' }).click();
  await page.getByText('Trang 2/3', { exact: false }).waitFor();
  await page.getByLabel('Có cảnh báo').check();
  await page.getByText('Trang 1/3', { exact: false }).waitFor();
  assert.ok(seen.some((r) => r.url.includes('/traces?hasWarnings=1&page=1')), 'filters reset to page 1');
  await page.getByRole('button', { name: /^Kiểm tra lượt/ }).first().click();
  await panel.getByText(ready['Tổng quan']).waitFor();
  await page.keyboard.press('Escape');
  // Xoá một trace: phải bấm hai lần.
  const removed = () => seen.filter((r) => r.method === 'DELETE' && r.url.endsWith('/traces/t1'));
  const removeButton = page.getByRole('button', { name: /^Xoá trace / }).first();
  await removeButton.click();
  assert.equal(removed().length, 0);
  await removeButton.getByText('Bấm lần nữa', { exact: false }).waitFor();   // nút lên nòng trễ một nhịp, nhấp đúp không xoá
  const reloaded = page.waitForResponse((r) => r.url().includes('/api/ai-inspector/traces?'));
  await removeButton.click();
  await reloaded;
  assert.equal(removed().length, 1);
  await page.getByLabel('Tìm trace').fill('khong-co');
  await page.getByLabel('Tìm trace').press('Enter');
  await page.getByText('Chưa có trace nào khớp', { exact: false }).waitFor();
  await shot(page, '10-history-empty');
  await page.getByRole('button', { name: 'Xoá bộ lọc' }).click();
  await page.getByRole('button', { name: 'Hội thoại' }).first().click();
  await page.getByText('Dạ cây thử A giá 100.000đ ạ.').waitFor();
  assert.equal(new URL(page.url()).pathname, '/inbox/chat');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('http://localhost/ai/inspector');
  await page.getByText('Trang 1/3', { exact: false }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'history page does not scroll sideways');
  const searchWidth = await page.getByLabel('Tìm trace').evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(searchWidth >= 180, 'search box stays usable on a narrow screen: ' + searchWidth);
  await shot(page, '11-history-narrow');

  // Settings.
  await page.getByLabel('Đi đến trang').selectOption('ai-inspector:settings');
  await page.getByText('Mức thu thập').waitFor();
  await shot(page, '12-settings-narrow');
  await page.setViewportSize({ width: 1366, height: 820 });
  await page.getByRole('radio', { name: /REDACTED/ }).check();
  await page.getByRole('switch', { name: /AI thật/ }).click();
  await page.getByText('có thể tốn phí', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Lưu cài đặt' }).click();
  await page.getByText('Đã lưu cài đặt Inspector').waitFor();
  const saved = seen.find((r) => r.method === 'PUT')?.body as Record<string, unknown>;
  assert.equal(saved.captureLevel, 'redacted');
  assert.equal(saved.sampleRate, 1);
  assert.equal(saved.retentionDays, 7);
  await shot(page, '13-settings');
  await page.getByRole('button', { name: 'Xoá trace cũ' }).click();
  assert.ok(!seen.some((r) => r.method === 'DELETE' && r.url.includes('before=')), 'first click only arms the button');
  await page.getByRole('button', { name: /Bấm lần nữa/ }).click();
  await page.getByText('Đã xoá 3 trace').waitFor();
  assert.match(seen.find((r) => r.method === 'DELETE' && r.url.includes('before='))!.url, /before=\d+&confirm=1/);

  // Prompt preview uses the unsaved draft and saves nothing.
  await page.goto('http://localhost/inbox/reply-settings');
  await page.getByLabel(/Bot là ai/).fill('Vai trò CHƯA LƯU (giả)');
  await page.getByRole('button', { name: 'Xem trước Prompt' }).click();
  await drawer.getByLabel('Tin nhắn giả của khách').fill('Còn cây thử A không?');
  await drawer.getByRole('button', { name: 'Dựng prompt' }).click();
  await drawer.getByText('không phải request đã gửi', { exact: false }).waitFor();
  assert.equal(await drawer.getByText('Đã gửi', { exact: true }).count(), 0, 'a preview never claims a segment was sent');
  await shot(page, '14-preview');
  const sent = seen.find((r) => r.url.endsWith('/preview'))?.body as { scope: string; draft: Record<string, unknown> };
  assert.deepEqual(sent, { scope: 'chat-hub.persona', draft: { persona: 'Vai trò CHƯA LƯU (giả)', businessProfile: { name: 'Vườn Thử', industry: 'Cây cảnh', searchKeywords: 'cây|chậu' }, model: 'deepseek-v4-flash', maxTokens: 800, message: 'Còn cây thử A không?' } });

  // Phase 3: playground, so sánh, phiên bản, kiểm thử, gợi ý. Không view nào tràn ngang ở hai bề rộng.
  const fits = async (name: string) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: tràn ngang`);
  await page.goto('http://localhost/ai/inspector');
  await page.getByRole('button', { name: /^Kiểm tra lượt/ }).first().click();
  await drawer.getByRole('tab', { name: /^Chẩn đoán/ }).click();
  await panel.getByText('Gộp đoạn kiến thức trùng (giả)').waitFor();
  await drawer.getByRole('tab', { name: 'Tổng quan' }).click();
  await panel.getByRole('button', { name: 'Thử trong Playground' }).click();
  await page.getByText('Bản nháp dữ liệu giả.').waitFor();
  assert.ok(seen.some((r) => r.url.includes('/playground/draft?traceId=t1')));
  assert.ok(await page.getByRole('button', { name: 'Live AI Test' }).isDisabled(), 'live tắt mặc định');
  await page.getByRole('button', { name: 'Mock Run' }).click();
  await page.getByText('[MOCK] Phản hồi giả lập').first().waitFor();
  await fits('playground');
  await shot(page, '15-playground');
  await page.getByRole('button', { name: 'So sánh: đặt làm bên A' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'So sánh: đặt làm bên B' }).click();
  await page.getByRole('button', { name: 'Mở So sánh' }).click();
  await page.getByText('Chỉ nêu khác biệt', { exact: false }).waitFor();
  await fits('compare');
  await shot(page, '16-compare');
  await page.goto('http://localhost/ai/inspector');
  for (const [key, ready, name] of [['ai-inspector:versions', 'Bản giả 2', '17-versions'], ['ai-inspector:tests', 'Hỏi giá (giả)', '18-tests']]) {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto('http://localhost/ai/inspector');
    await page.getByLabel('Đi đến trang').selectOption(key);
    await page.getByText(ready).first().waitFor();
    await fits(name + ' 390');
    await shot(page, name + '-narrow');
    await page.setViewportSize({ width: 1366, height: 820 });
    await fits(name);
    await shot(page, name);
  }
  await page.getByRole('button', { name: /^Chạy tất cả/ }).click();
  await page.getByText('PASS').first().waitFor();
  await shot(page, '19-test-result');
  for (const key of ['ai-inspector:playground', 'ai-inspector:compare']) {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto('http://localhost/ai/inspector');
    await page.getByLabel('Đi đến trang').selectOption(key);
    await page.getByText(key.endsWith('compare') ? 'Bên A' : 'Bản sao độc lập', { exact: false }).first().waitFor();
    await fits(key + ' 390');
    await shot(page, key.split(':')[1] + '-narrow');
  }
  assert.ok(!seen.some((r) => r.url.includes('/playground/run') && (r.body as { mode: string }).mode === 'live'));

  assert.ok(!seen.some((r) => r.url.includes('example.test')), 'media URLs are never fetched');
  assert.deepEqual(errors, []);
  console.log('AI Inspector smoke passed');
} finally {
  await browser.close();
}
