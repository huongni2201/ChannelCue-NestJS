import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SILENCE_DB, keepTrimmed, silenceTrimArgs } from '../dist/backend/modules/video-studio/audio-plan.mjs';

test('silenceTrimArgs: cắt đầu và các đoạn lặng > 0.35s ở -45dB', () => {
  assert.equal(SILENCE_DB, -45);
  const a = silenceTrimArgs('in.mp3', 'out.mp3');
  assert.deepEqual([a[0], a[1], a.at(-1)], ['-i', 'in.mp3', 'out.mp3']);
  assert.ok(a.join(' ').includes('silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB:stop_duration=0.35'));
});

test('keepTrimmed', () => {
  assert.deepEqual([keepTrimmed(4, 3.2), keepTrimmed(4, 0.2), keepTrimmed(4, 1), keepTrimmed(4, 0)], [true, false, false, false]);
});
