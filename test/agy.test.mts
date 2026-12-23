import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';

test('agy chỉ được lưu cho research, write, media, tryon', () => {
  const s: Record<string, unknown> = {};
  const agy = { provider: 'agy' };
  applyAiPatch(s, { aiProvider: 'agy', aiUse: { research: agy, write: agy, media: agy, tryon: agy, video: agy, rewrite: agy } });
  assert.equal(s.aiProvider, undefined);
  for (const p of ['research', 'write', 'media', 'tryon'] as const) assert.equal(readAiSettings(s, p).provider, 'agy');
  for (const p of ['video', 'rewrite'] as const) assert.equal(readAiSettings(s, p).provider, '');
  assert.equal(readAiSettings({ aiUse: { video: agy } }, 'video').provider, '');
  assert.equal(readAiSettings({ aiProvider: 'agy' }, 'write').provider, '');
  assert.deepEqual(Object.keys(readAiSettings(s).tabs), ['chatgpt', 'gemini', 'muse']);
});
