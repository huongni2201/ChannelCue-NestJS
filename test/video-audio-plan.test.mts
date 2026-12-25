import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SILENCE_DB, finalMixArgs, keepTrimmed, sfxCues, silenceTrimArgs } from '../dist/backend/modules/video-studio/audio-plan.mjs';

test('silenceTrimArgs: cắt đầu và các đoạn lặng > 0.35s ở -45dB', () => {
  assert.equal(SILENCE_DB, -45);
  const a = silenceTrimArgs('in.mp3', 'out.mp3');
  assert.deepEqual([a[0], a[1], a.at(-1)], ['-i', 'in.mp3', 'out.mp3']);
  assert.ok(a.join(' ').includes('silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB:stop_duration=0.35'));
});

test('keepTrimmed', () => {
  assert.deepEqual([keepTrimmed(4, 3.2), keepTrimmed(4, 0.2), keepTrimmed(4, 1), keepTrimmed(4, 0)], [true, false, false, false]);
});

test('sfxCues: cộng dồn giay+pause, trừ phần chồng chuyển cảnh, bỏ cảnh đầu', () => {
  assert.deepEqual(
    sfxCues([{ seconds: 2 }, { seconds: 3 }, { seconds: 1 }], 0.25, 1 / 3).map((x) => +x.toFixed(2)),
    [1.92, 4.83],
  );
});

test('finalMixArgs: có nhạc → lặp nhạc, sidechaincompress theo giọng, amix duration=first', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25 }).join(' ');
  for (const part of ['-stream_loop -1', 'volume=0.25', 'sidechaincompress', 'amix=inputs=2:duration=first', 'o.mp4']) {
    assert.ok(s.includes(part), part);
  }
});

test('finalMixArgs: không nhạc, không sfx → giữ nguyên âm thanh, không filter_complex', () => {
  assert.equal(finalMixArgs({ video: 'v.mp4', out: 'o.mp4', musicVolume: 0.25 }).includes('-filter_complex'), false);
});

test('finalMixArgs: sfx → adelay theo mili giây', () => {
  assert.ok(
    finalMixArgs({ video: 'v.mp4', out: 'o.mp4', musicVolume: 0.25, sfx: [{ file: 'w.mp3', at: 1.92 }] })
      .join(' ')
      .includes('adelay=1920|1920'),
  );
});

test('finalMixArgs: không có giọng → không dùng [0:a], nhạc làm mốc và cắt theo video', () => {
  const a = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25, hasAudio: false });
  const s = a.join(' ');
  assert.equal(s.includes('[0:a]'), false);
  assert.equal(s.includes('sidechaincompress'), false);
  assert.ok(a.includes('-shortest'));
  assert.ok(s.includes('amix=inputs=1:duration=longest'));
});
