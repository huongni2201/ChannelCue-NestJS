import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildResearchPrompt,
  parseResearchReply,
  researchMarket,
  setWebChatBridge,
  getWebChatStatus,
} from '../dist/backend/modules/video-studio/trend-research.mjs';

test('Video Studio market research runs via configured browser AI without any API keys', async (t) => {
  const prompts: string[] = [];
  setWebChatBridge({
    status: () => ({
      ready: true,
      provider: 'chatgpt',
      providerLabel: 'ChatGPT',
      accountLabel: 'ChatGPT cá nhân',
      problem: '',
      providers: [
        { id: 'chatgpt', label: 'ChatGPT' },
        { id: 'gemini', label: 'Gemini' },
        { id: 'muse', label: 'Muse (Meta)' },
      ],
    }),
    ask: async (prompt, opts) => {
      prompts.push(prompt);
      assert.ok((opts?.timeoutMs ?? 0) >= 180_000, 'research timeout should allow long browser replies');
      return {
        provider: 'chatgpt',
        text: [
          '## Tóm tắt',
          '- Khách hàng quan tâm nhất đến chi phí thay lõi và mùi clo [1].',
          '',
          '## Khách hàng than gì',
          '- Lõi lọc nhanh bẩn, không biết khi nào cần thay [1].',
          '',
          '## Gợi ý dựng video',
          '- Mở bằng cảnh đo nước máy tại nhà.',
          '',
          '```json',
          JSON.stringify({
            videos: [
              {
                title: 'Review máy lọc nước gia đình sau 1 năm',
                channel: 'Gia dụng thông minh',
                platform: 'tiktok',
                link: 'https://www.tiktok.com/@giadung/video/123456789',
                views: '120k',
                likes: 4500,
                date: '2026-11-20',
                seconds: '0:45',
              },
              {
                title: 'Link không hợp lệ phải bị bỏ',
                platform: 'youtube',
                link: 'not-a-url',
              },
              {
                title: '净水器测评',
                channel: '测评君',
                platform: 'xiaohongshu',
                link: 'https://www.xiaohongshu.com/explore/697c0eee000000000a03c308',
                views: null,
                likes: '1.2万',
              },
            ],
          }),
          '```',
        ].join('\n'),
      };
    },
  });
  t.after(() => setWebChatBridge(null));

  const schedule = {
    keywords: 'máy lọc nước',
    region: 'Hà Nội',
    competitors: 'Karofi, Kangaroo',
    brand: 'AquaHome',
    direction: 'top',
    frame: 90,
    duration: 'short',
    platform: ['tiktok', 'youtube', 'instagram', 'douyin', 'kuaishou', 'xiaohongshu'],
  };

  const prompt = buildResearchPrompt(schedule);
  assert.match(prompt, /máy lọc nước/);
  assert.match(prompt, /Xiaohongshu/);
  assert.match(prompt, /AquaHome/);

  const result = await researchMarket(schedule);
  assert.equal(prompts.length, 1);
  assert.equal(result.provider, 'chatgpt');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].platform, 'tiktok');
  assert.equal(result.items[0].views, 120000);
  assert.equal(result.items[0].seconds, 45);
  assert.equal(result.items[1].platform, 'xiaohongshu');
  assert.equal(result.items[1].views, null);
  assert.equal(result.items[1].likes, 12000);
  assert.match(result.report.text, /## Gợi ý dựng video/);
  assert.doesNotMatch(result.report.text, /```json/);
});

test('Video Studio market research rejects cleanly when browser AI is not configured in Settings', async (t) => {
  setWebChatBridge({
    status: () => ({
      ready: false,
      provider: '',
      providerLabel: '',
      accountLabel: '',
      problem: 'chưa chọn nhà cung cấp AI ở Cài đặt',
    }),
    ask: async () => {
      throw new Error('should not call ask');
    },
  });
  t.after(() => setWebChatBridge(null));

  assert.equal(getWebChatStatus().ready, false);
  await assert.rejects(
    () => researchMarket({ keywords: 'máy lọc nước', platform: ['tiktok'] }),
    /chưa chọn nhà cung cấp AI ở Cài đặt/,
  );
});

test('parseResearchReply handles report without any JSON video block', () => {
  const { videos, reportMarkdown } = parseResearchReply('## Tóm tắt\n- Báo cáo thuần chữ từ Gemini web.');
  assert.deepEqual(videos, []);
  assert.match(reportMarkdown, /Báo cáo thuần chữ/);
});

test('Video Studio /search works without x-api-key when browser AI is configured', async (t) => {
  const { startStudioApp } = await import('./helpers/studio-app.mts');
  const { base, close } = await startStudioApp({
    status: () => ({
      ready: true,
      provider: 'gemini',
      providerLabel: 'Gemini',
      accountLabel: 'Gemini chính',
      problem: '',
    }),
    ask: async () => ({
      provider: 'gemini',
      text: '## Tóm tắt\n- Xu hướng máy lọc nước âm tủ đang tăng.\n\n```json\n{"videos":[]}\n```',
    }),
  });
  t.after(close);

  const ownHeaders = { 'sec-fetch-site': 'same-origin' };

  const machine = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machine.browserAI.ready, true);
  assert.equal(machine.browserAI.provider, 'gemini');

  const searchRes = await fetch(`${base}/search`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ keywords: 'máy lọc nước', direction: 'top', frame: 90, duration: 'all', platform: ['tiktok', 'xiaohongshu'], report: true }),
  });
  assert.equal(searchRes.status, 200);
  const data = await searchRes.json();
  assert.equal(data.provider, 'gemini');
  assert.match(data.report.text, /máy lọc nước âm tủ/);
  assert.deepEqual(data.items, []);
});

test('Video Studio market research rejects transient status text like "Đang tìm kiếm trên web"', async (t) => {
  setWebChatBridge({
    status: () => ({
      ready: true,
      provider: 'gemini',
      providerLabel: 'Gemini',
      accountLabel: '1 tài khoản, tự cân bằng tải',
      problem: '',
    }),
    ask: async () => ({
      provider: 'gemini',
      text: 'Đang tìm kiếm trên web',
    }),
  });
  t.after(() => setWebChatBridge(null));

  await assert.rejects(
    () => researchMarket({ keywords: 'quần áo nữ', direction: 'top', frame: 7, duration: 'short', platform: ['tiktok'] }),
    /trạng thái tạm|Đang tìm kiếm trên web/i,
  );
});

test('parseResearchReply falls back to real video URLs in Markdown and tolerates trailing JSON commas', () => {
  const fromMd = parseResearchReply([
    '## Tóm tắt',
    '- Video bán chạy về váy linen mùa hè.',
    '## Video top đúng ngách',
    '- [Phối đồ quần áo nữ công sở](https://www.tiktok.com/@thoitrang/video/7412345678901234567)',
    '- Review haul mùa hè: https://www.youtube.com/shorts/abcDEF12345',
    '- Trang không phải video bị bỏ qua: https://www.tiktok.com/discover và https://example.com/blog',
    '',
    '```json',
    '{"videos":[]}',
    '```',
  ].join('\n'));
  assert.equal(fromMd.videos.length, 2);
  assert.equal(fromMd.videos[0].platform, 'tiktok');
  assert.equal(fromMd.videos[0].title, 'Phối đồ quần áo nữ công sở');
  assert.equal(fromMd.videos[1].platform, 'youtube');
  assert.equal(fromMd.videos[1].link, 'https://www.youtube.com/shorts/abcDEF12345');

  const trailingComma = parseResearchReply([
    '## Tóm tắt',
    '- Có dữ liệu.',
    '```json',
    '{"videos":[{"title":"Áo sơ mi nữ","platform":"instagram","link":"https://www.instagram.com/reel/CxYz123/",},]}',
    '```',
  ].join('\n'));
  assert.equal(trailingComma.videos.length, 1);
  assert.equal(trailingComma.videos[0].platform, 'instagram');
});
