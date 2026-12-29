import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-spec-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { sceneDurations } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');
const { finalMixArgs } = await import('../dist/backend/modules/video-studio/audio-plan.mjs');

test('finalMixArgs: video có tiếng gốc và nhạc nền → tiếng gốc ở trong bản trộn, nhạc bị hạ theo nó', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25, hasAudio: true }).join(' ');
  assert.match(s, /\[0:a\]asplit=2\[voice\]\[sc\]/);
  assert.match(s, /\[voice\]\[ducked\]amix=inputs=2:duration=first/);
});

test('finalMixArgs: video không có luồng tiếng → không tham chiếu [0:a]', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25, hasAudio: false }).join(' ');
  assert.doesNotMatch(s, /\[0:a\]/);
});

test('thời lượng cảnh theo ý AI nhưng tổng vẫn đúng thời lượng video', () => {
  const uneven = sceneDurations([2, 3.5, 6], 3, 15);
  assert.ok(uneven[2] > uneven[1] && uneven[1] > uneven[0]);
  assert.ok(Math.abs(uneven.reduce((a, b) => a + b, 0) - 15) < 0.05);
  assert.deepEqual(sceneDurations([], 3, 15), [5, 5, 5]);
  assert.deepEqual(sceneDurations([99, 'x', -1], 3, 15).map((d) => d > 0), [true, true, true]);
});
