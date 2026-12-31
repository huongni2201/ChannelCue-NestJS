// Video ngắn: mọi bước AI nhận toàn bộ ảnh người dùng đưa lên, mỗi cảnh một ảnh chính.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';

const { sheetVideoPrompt } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');
const { buildEditPrompt, readEditBrief } = await import('../dist/backend/modules/video-studio/ai-edit.mjs');
const { PRODUCTS_DIR } = await import('../dist/backend/modules/video-studio/service.mjs');
const { startStudioApp } = await import('./helpers/studio-app.mts');

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
const projectId = 'c'.repeat(32);
const dir = path.join(PRODUCTS_DIR, projectId);
const photo = (n: number) => `anh-${n}.png`;
const names = (count: number) => Array.from({ length: count }, (_, i) => photo(i + 1));
const paint = (file: string, size: string) => execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=red:s=${size}`, '-frames:v', '1', file]);
const pixelSize = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

const asks: { prompt: string; files: string[]; bytes: Buffer[] }[] = [];
const media: { prompt: string; files: string[] }[] = [];
let answer: unknown;
const ready = () => ({ ready: true, provider: 'gemini', providerLabel: 'Gemini', accountLabel: '', problem: '' });
let app: Awaited<ReturnType<typeof startStudioApp>>;

before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  // Ảnh thật có cỡ và chiều khác nhau.
  names(10).forEach((name, i) => paint(path.join(dir, name), i % 2 ? '64x36' : '36x64'));
  paint(path.join(dir, 'bang-1.png'), '64x64');
  app = await startStudioApp({
    status: ready, mediaStatus: ready, videoStatus: ready,
    ask: async (prompt: string, opts: { files: string[] }) => {
      asks.push({ prompt, files: opts.files, bytes: opts.files.map((f) => fs.readFileSync(f)) });
      return { text: JSON.stringify(answer), provider: 'gemini' };
    },
    makeMedia: async (_kind: string, prompt: string, opts: { files: string[] }) => {
      media.push({ prompt, files: opts.files.map((f) => path.basename(f)) });
      return { buf: fs.readFileSync(path.join(dir, 'bang-1.png')), type: 'image/png', provider: 'gemini' };
    },
  });
});
after(() => app.close());

const post = async (route: string, body: object) => {
  const res = await fetch(`${app.base}/create/${route}`, {
    method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify({ projectId, createType: 'product', topic: 'Tour Phú Quốc', ...body }),
  });
  return { status: res.status, json: await res.json() };
};
const scenes = (photos: unknown[]) => ({ scenes: photos.map((n, i) => ({ duration: 2.5, narration: '', visualPrompt: `Khung ${i + 1}`, motionPrompt: 'Pan', photo: n })) });

test('chia cảnh: AI chọn ảnh cho từng cảnh, số ảnh lạ thì để trang tự chia', async () => {
  answer = scenes([3, 1, 99, 'x']);
  const { status, json } = await post('storyboard', { targetDuration: 10, referenceFileNames: names(3) });
  assert.equal(status, 200);
  assert.deepEqual(json.scenes.map((s: any) => s.refFileName), [photo(3), photo(1), undefined, undefined]);
  const { prompt, files } = asks.at(-1)!;
  assert.deepEqual(files.map((f) => path.basename(f)), names(3), 'tới 4 ảnh thì gửi nguyên ảnh');
  assert.match(prompt, /"photo"/);
});

test('hơn 4 ảnh: ghép thành tấm lưới để AI thấy hết, rồi xoá tệp tạm', async () => {
  answer = scenes([10, 5, 1, 2]);
  const { json } = await post('storyboard', { targetDuration: 10, referenceFileNames: names(10) });
  assert.equal(json.scenes[0].refFileName, photo(10));
  const { prompt, files, bytes } = asks.at(-1)!;
  assert.equal(files.length, 2);
  assert.deepEqual(bytes.map(pixelSize), [[1536, 1536], [1536, 1536]]);
  assert.match(prompt, /Tệp 1[^\n]*ảnh 1–5/);
  assert.match(prompt, /Tệp 2[^\n]*ảnh 6–10/);
  assert.ok(files.every((f) => !fs.existsSync(f)));

  answer = { hook: 'H', body: 'B', cta: 'C' };
  assert.equal((await post('script', { targetDuration: 10, referenceFileNames: names(10) })).status, 200);
  assert.equal(asks.at(-1)!.files.length, 2);
});

test('góc nội dung từ link sản phẩm: cũng gửi đủ ảnh', async () => {
  answer = { scripts: [{ angle: 'benefit', hook: 'H', body: 'B', cta: 'C' }] };
  await post('script-angles', { product: { title: 'Bình' }, angles: ['benefit'], referenceFileNames: names(10) });
  assert.equal(asks.at(-1)!.files.length, 2);
  assert.match(asks.at(-1)!.prompt, /Tệp 2[^\n]*ảnh 6–10/);
});

test('ảnh storyboard: gửi mọi ảnh và ghi ô nào dùng ảnh nào', async () => {
  const sheet = (count: number, over = {}) => post('storyboard-sheet', {
    sheetIndex: 1, gridSize: 2, styleFileName: 'bang-1.png', referenceFileNames: names(count),
    scenes: [2, 1, 2, 0].map((n, i) => ({ id: `s${i}`, visualPrompt: `Khung ${i + 1}`, refFileName: n ? photo(n) : undefined })), ...over,
  });
  assert.equal((await sheet(3)).status, 200);
  assert.deepEqual(media.at(-1)!.files, [...names(3), 'bang-1.png']);
  assert.match(media.at(-1)!.prompt, /Row 1 Col 2 \(photo 1\): Khung 2/);
  assert.match(media.at(-1)!.prompt, /LAST attached image is storyboard sheet #1/);

  // 4 ảnh trở lên: ghép lưới để còn chỗ cho bảng 1.
  assert.equal((await sheet(10)).status, 200);
  assert.deepEqual(media.at(-1)!.files, ['anh-1.png', 'anh-2.png', 'bang-1.png']);
  assert.match(media.at(-1)!.prompt, /Tệp 2[^\n]*ảnh 6–10/);

  assert.equal((await sheet(0)).status, 400, 'không có ảnh');
});

test('prompt video và prompt dựng dùng được cho cả sản phẩm lẫn nơi chốn', () => {
  const clip = { gridSize: 2, sheetIndex: 1, sheetCount: 2, scenes: [{ duration: 2, motionPrompt: 'Pan' }] };
  assert.match(sheetVideoPrompt(clip, 'muse', false), /product, people, place/);

  const list = Array.from({ length: 4 }, () => ({ duration: 2, motionPrompt: 'Pan' }));
  assert.match(buildEditPrompt(readEditBrief({}, list, '9:16', 'Tour')), /không bán một món hàng/);
});

test('bước dựng cuối bám kịch bản và CTA đã duyệt, không ép mua', () => {
  const list = Array.from({ length: 4 }, () => ({ duration: 2, motionPrompt: 'Pan' }));
  const text = buildEditPrompt(readEditBrief({ brief: { cta: 'Nhắn tin nhận lịch' } }, list, '9:16', 'Tour'));
  for (const old of ['vì sao nên mua', 'như người bán hàng', 'lời kêu gọi mua ở cuối', 'và lời mời mua', 'video quảng cáo']) assert.ok(!text.includes(old), old);
  assert.match(text, /MỘT video ngắn hoàn chỉnh/);
  assert.match(text, /để người xem nắm ngay ý chính của kịch bản đã duyệt/);
  assert.match(text, /tự nhiên như đang nói với người xem, khớp từng cảnh; kết bằng CTA đã duyệt, không có CTA thì không tự thêm lời mời mua/);
  assert.match(text, /cảm xúc khi mặc hoặc dùng, và CTA đã duyệt/);
  assert.ok(text.includes('Nhắn tin nhận lịch'));
});
