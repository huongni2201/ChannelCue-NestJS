import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildResearchPrompt,
  parseResearchReply,
  researchMarket,
  setWebChatBridge,
  getWebChatStatus,
} from '../backend/video-studio/dist/trend-research.mjs';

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
                tieuDe: 'Review máy lọc nước gia đình sau 1 năm',
                kenh: 'Gia dụng thông minh',
                nen: 'tiktok',
                link: 'https://www.tiktok.com/@giadung/video/123456789',
                xem: '120k',
                thich: 4500,
                ngay: '2026-11-20',
                giay: '0:45',
              },
              {
                tieuDe: 'Link không hợp lệ phải bị bỏ',
                nen: 'youtube',
                link: 'not-a-url',
              },
              {
                tieuDe: '净水器测评',
                kenh: '测评君',
                nen: 'xiaohongshu',
                link: 'https://www.xiaohongshu.com/explore/697c0eee000000000a03c308',
                xem: null,
                thich: '1.2万',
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
    tuKhoa: 'máy lọc nước',
    khuVuc: 'Hà Nội',
    doiThu: 'Karofi, Kangaroo',
    thuongHieu: 'AquaHome',
    huong: 'top',
    khung: 90,
    doDai: 'ngan',
    nen: ['tiktok', 'youtube', 'instagram', 'douyin', 'kuaishou', 'xiaohongshu'],
  };

  const prompt = buildResearchPrompt(schedule);
  assert.match(prompt, /máy lọc nước/);
  assert.match(prompt, /Xiaohongshu/);
  assert.match(prompt, /AquaHome/);

  const result = await researchMarket(schedule);
  assert.equal(prompts.length, 1);
  assert.equal(result.nhaCungCap, 'chatgpt');
  assert.equal(result.ds.length, 2);
  assert.equal(result.ds[0].nen, 'tiktok');
  assert.equal(result.ds[0].xem, 120000);
  assert.equal(result.ds[0].giay, 45);
  assert.equal(result.ds[1].nen, 'xiaohongshu');
  assert.equal(result.ds[1].xem, null);
  assert.equal(result.ds[1].thich, 12000);
  assert.match(result.baoCao.chu, /## Gợi ý dựng video/);
  assert.doesNotMatch(result.baoCao.chu, /```json/);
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
    () => researchMarket({ tuKhoa: 'máy lọc nước', nen: ['tiktok'] }),
    /chưa chọn nhà cung cấp AI ở Cài đặt/,
  );
});

test('parseResearchReply handles report without any JSON video block', () => {
  const { videos, reportMarkdown } = parseResearchReply('## Tóm tắt\n- Báo cáo thuần chữ từ Gemini web.');
  assert.deepEqual(videos, []);
  assert.match(reportMarkdown, /Báo cáo thuần chữ/);
});

test('Video Studio /search works without x-api-key when browser AI is configured', async (t) => {
  process.env.REVID_GOP = '1';
  const { server, setWebChatBridge: attachBridge } = await import('../backend/video-studio/dist/server.mjs');
  attachBridge({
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
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as any).port));
  });
  t.after(async () => {
    attachBridge(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const base = `http://127.0.0.1:${port}`;
  const ownHeaders = { 'sec-fetch-site': 'same-origin' };

  const machine = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machine.aiTrinhDuyet.ready, true);
  assert.equal(machine.aiTrinhDuyet.provider, 'gemini');

  const searchRes = await fetch(`${base}/search`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ tuKhoa: 'máy lọc nước', huong: 'top', khung: 90, doDai: 'all', nen: ['tiktok', 'xiaohongshu'], baoCao: true }),
  });
  assert.equal(searchRes.status, 200);
  const data = await searchRes.json();
  assert.equal(data.nhaCungCap, 'gemini');
  assert.match(data.baoCao.chu, /máy lọc nước âm tủ/);
  assert.deepEqual(data.ds, []);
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
    () => researchMarket({ tuKhoa: 'quần áo nữ', huong: 'top', khung: 7, doDai: 'ngan', nen: ['tiktok'] }),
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
  assert.equal(fromMd.videos[0].nen, 'tiktok');
  assert.equal(fromMd.videos[0].tieuDe, 'Phối đồ quần áo nữ công sở');
  assert.equal(fromMd.videos[1].nen, 'youtube');
  assert.equal(fromMd.videos[1].link, 'https://www.youtube.com/shorts/abcDEF12345');

  const trailingComma = parseResearchReply([
    '## Tóm tắt',
    '- Có dữ liệu.',
    '```json',
    '{"videos":[{"tieuDe":"Áo sơ mi nữ","nen":"instagram","link":"https://www.instagram.com/reel/CxYz123/",},]}',
    '```',
  ].join('\n'));
  assert.equal(trailingComma.videos.length, 1);
  assert.equal(trailingComma.videos[0].nen, 'instagram');
});
