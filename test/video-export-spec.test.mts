import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-spec-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { buildRenderSpec, sceneDurations } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');
const { finalMixArgs } = await import('../dist/backend/modules/video-studio/audio-plan.mjs');

const project = '3'.repeat(32);
const build = (over: Record<string, unknown> = {}) => buildRenderSpec({ scenes: [{ narration: 'a' }], ...over }, project).spec;

test('tiếng gốc của clip được giữ mặc định; chỉ tắt khi người dùng chọn', () => {
  assert.equal(build().keepClipAudio, true);
  assert.equal(build({ keepClipAudio: false }).keepClipAudio, false);
});

test('finalMixArgs: video có tiếng gốc và nhạc nền → tiếng gốc ở trong bản trộn, nhạc bị hạ theo nó', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25, hasAudio: true }).join(' ');
  assert.match(s, /\[0:a\]asplit=2\[voice\]\[sc\]/);
  assert.match(s, /\[voice\]\[ducked\]amix=inputs=2:duration=first/);
});

test('finalMixArgs: video không có luồng tiếng → không tham chiếu [0:a]', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25, hasAudio: false }).join(' ');
  assert.doesNotMatch(s, /\[0:a\]/);
});

test('lời đọc gộp cả bảng dài hơn 600 ký tự không bị cắt; quá giới hạn thì báo lỗi thay vì cắt', () => {
  const narration = `${'Máy lọc nước dùng tốt cho cả nhà. '.repeat(60)}Đặt mua ngay hôm nay.`;
  assert.ok(narration.length > 2000);
  assert.equal(build({ scenes: [{ narration }] }).scenes[0].narration, narration);
  assert.throws(() => build({ scenes: [{ narration: 'a' }, { narration: 'x'.repeat(8001) }] }), { status: 400, message: /cảnh 2/ });
});

test('tên tệp không còn trên đĩa bị từ chối thay vì dựng nền trống', () => {
  build();
  fs.writeFileSync(path.join(tmp, 'products', project, 'co.png'), 'x');
  assert.ok(build({ scenes: [{ mediaFileName: 'co.png' }], logoFileName: 'co.png' }).scenes[0].mediaFile);
  assert.throws(() => build({ scenes: [{ mediaFileName: 'co.png' }, { mediaFileName: 'mat.mp4' }] }), { status: 400, message: /cảnh 2/ });
  assert.throws(() => build({ logoFileName: 'mat.png' }), { status: 400, message: /logo/ });
  assert.throws(() => build({ musicFileName: 'mat.mp3' }), { status: 400, message: /nhạc nền/ });
  assert.throws(() => build({ musicFileName: '..' }), { status: 400 });
});

test('âm lượng nhạc nền 0 được giữ là 0', () => {
  assert.equal(build({ musicVolume: 0 }).musicVolume, 0);
  assert.equal(build().musicVolume, 0.25);
});

test('thời lượng cảnh theo ý AI nhưng tổng vẫn đúng thời lượng video', () => {
  const uneven = sceneDurations([2, 3.5, 6], 3, 15);
  assert.ok(uneven[2] > uneven[1] && uneven[1] > uneven[0]);
  assert.ok(Math.abs(uneven.reduce((a, b) => a + b, 0) - 15) < 0.05);
  assert.deepEqual(sceneDurations([], 3, 15), [5, 5, 5]);
  assert.deepEqual(sceneDurations([99, 'x', -1], 3, 15).map((d) => d > 0), [true, true, true]);
});
