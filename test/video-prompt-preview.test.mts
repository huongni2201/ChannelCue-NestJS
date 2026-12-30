// Prompt video gửi AI: lời đọc, phụ đề do AI làm; đường xem trước dựng đúng prompt đó.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { z } from 'zod';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-prompt-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { sheetVideoPrompt, sceneVideoPrompt, shortEnough } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');
const { buildEditPrompt, readEditBrief } = await import('../dist/backend/modules/video-studio/ai-edit.mjs');
const { startStudioApp } = await import('./helpers/studio-app.mts');

const sheet = { gridSize: 3, format: '9:16', topic: 'Bình giữ nhiệt', scenes: [{ duration: 3, motionPrompt: 'Pan', narration: 'Giữ nóng\n  cả ngày.' }, { duration: 3, motionPrompt: 'Spin' }] };

test('video sản phẩm: AI làm giọng đọc và phụ đề theo lời thoại từng cảnh', () => {
  const prompt = sheetVideoPrompt(sheet, 'muse', false);
  assert.match(prompt, /Shot 1 \([^\n]*\): Pan \| Lời thoại: "Giữ nóng cả ngày\."\n/);
  assert.match(prompt, /Vietnamese voice-over/);
  assert.match(prompt, /burn in Vietnamese subtitles/);
  assert.doesNotMatch(prompt, /no voice-over|No on-screen text/);
  assert.match(sheetVideoPrompt({ ...sheet, brief: { language: 'en' } }, 'muse', false), /English voice-over/);
});

test('video sản phẩm: cảnh không lời, hoặc Antigravity sẽ thêm lời sau, thì clip không lời không chữ', () => {
  const silent = { ...sheet, scenes: [{ duration: 3, motionPrompt: 'Pan' }] };
  for (const prompt of [sheetVideoPrompt(silent, 'muse', false), sheetVideoPrompt(sheet, 'muse', true)]) {
    assert.match(prompt, /no voice-over/i);
    assert.match(prompt, /No on-screen text/);
    assert.doesNotMatch(prompt, /Lời thoại/);
  }
});

test('video nhiều clip: hook chỉ ở clip đầu, mọi clip tả cùng một giọng và nhạc', () => {
  const clip = (sheetIndex: number) => sheetVideoPrompt({ ...sheet, gridSize: 2, sheetIndex, sheetCount: 4 }, 'muse', false);
  assert.match(clip(0), /clip 1 of 4/);
  assert.match(clip(0), /Shot 1 is the hook/);
  assert.match(clip(3), /clip 4 of 4/);
  assert.doesNotMatch(clip(3), /Shot 1 is the hook/);
  const voice = (prompt: string) => prompt.match(/Use the same narrator[^\n]*/)?.[0];
  assert.ok(voice(clip(0)));
  assert.equal(voice(clip(0)), voice(clip(3)));
});

test('lời đọc quá dài: hỏi lại đúng một lần rồi nhận', () => {
  const schema = shortEnough(z.object({ hook: z.string() }), (v) => [[v.hook]], 10);
  const long = { hook: 'chữ '.repeat(80) };
  assert.match(schema.safeParse(long).error!.issues[0].message, /80 chữ, tối đa 45 chữ/);
  assert.equal(schema.safeParse(long).success, true);
  const broken = shortEnough(z.object({ hook: z.string() }), (v) => [[v.hook]], 10);
  assert.equal(broken.safeParse({}).success, false);
  assert.equal(broken.safeParse(long).success, true, 'lượt đầu sai cấu trúc cũng tính là đã hỏi');
  assert.equal(shortEnough(z.object({ hook: z.string() }), (v) => [[v.hook]], 10).safeParse({ hook: 'chữ '.repeat(45) }).success, true);
});

test('Antigravity: nhận cả kịch bản và nội dung từng clip theo thứ tự ghép', () => {
  const scenes = Array.from({ length: 8 }, (_, i) => ({ duration: 2, motionPrompt: `Pan ${i + 1}`, narration: `Lời ${i + 1}` }));
  const prompt = buildEditPrompt(readEditBrief({ brief: { hook: 'HOOK', body: 'BODY', cta: 'CTA' } }, scenes, '9:16', 'Bình'));
  assert.match(prompt, /Ghép 2 clip clip-1\.mp4, clip-2\.mp4 .*MỘT video.*16 giây/);
  assert.match(prompt, /- clip-1\.mp4: Pan 1 \| Pan 2 \| Pan 3 \| Pan 4\n- clip-2\.mp4: Pan 5/);
  for (const part of ['HOOK', 'BODY', 'CTA', 'Lời 1', 'Lời 8', '14.0-16.0s']) assert.ok(prompt.includes(part), part);
  // Chữ nhấn đổi theo câu thay cho phụ đề cố định ở đáy; tắt phụ đề vẫn giữ nhịp hình.
  assert.match(prompt, /câu nào hình đã nói đủ thì để trống/);
  assert.match(prompt, /Chữ nằm SAU người hoặc sản phẩm/);
  assert.match(prompt, /\(\\move, \\t, \\fscx/);
  const noText = buildEditPrompt(readEditBrief({ brief: { includeSubtitles: false } }, scenes, '9:16', 'Bình'));
  assert.match(noText, /Không chèn phụ đề/);
  assert.match(noText, /Nhịp hình/);
  assert.doesNotMatch(noText, /Chữ trên hình \(/);
  assert.doesNotMatch(buildEditPrompt(readEditBrief({}, scenes.slice(0, 4), '9:16', 'Bình')), /clip-2|Mặc định giữ thứ tự clip/);
});

test('video một cảnh: có lời thoại thì yêu cầu giọng đọc và phụ đề, không có thì thôi', () => {
  const scene = { prompt: 'Quán cà phê', motionPrompt: 'Zoom', duration: 6, format: '16:9', imageFileName: 'a.png' };
  const spoken = sceneVideoPrompt({ ...scene, narration: 'Chào bạn.' }, 'muse');
  assert.match(spoken, /Lời thoại: "Chào bạn\."/);
  assert.match(spoken, /Vietnamese voice-over/);
  assert.match(spoken, /Reference Lock \(Image-to-Video\)/);
  assert.doesNotMatch(sceneVideoPrompt(scene, 'muse'), /voice-over|Lời thoại/);
});

test('create/prompt-preview trả prompt khi chưa cấu hình AI video và chưa có tệp; trang lạ bị chặn', async (t) => {
  const app = await startStudioApp();
  t.after(() => app.close());
  const ask = (body: unknown, site = 'same-origin') => fetch(`${app.base}/create/prompt-preview`, {
    method: 'POST', headers: { 'sec-fetch-site': site, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const res = await ask({ kind: 'sheet', ...sheet });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).prompt, sheetVideoPrompt(sheet, '', false));
  assert.equal((await ask({ kind: 'sheet', scenes: [] })).status, 400);
  assert.equal((await ask({ kind: 'scene' })).status, 400);
  assert.equal((await ask({ kind: 'sheet', ...sheet }, 'cross-site')).status, 403);
});
