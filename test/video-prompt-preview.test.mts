// Prompt video gửi AI: lời đọc, phụ đề do AI làm; đường xem trước dựng đúng prompt đó.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-prompt-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { sheetVideoPrompt, sceneVideoPrompt } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');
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
    assert.match(prompt, /no voice-over/);
    assert.match(prompt, /No on-screen text/);
    assert.doesNotMatch(prompt, /Lời thoại/);
  }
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
