import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';
import { buildTryOnPrompt, DEFAULT_TRYON_PROMPT, resolveMediaFile } from '../dist/backend/modules/social/ai/tryon.js';
import { MEDIA_DIR } from '../dist/backend/infrastructure/media.js';

test('settings AI: mục tryon lưu nhà cung cấp riêng và có thể đổi giữa muse/gemini/chatgpt', () => {
  const s: Record<string, unknown> = { aiProvider: 'gemini' };
  applyAiPatch(s, { aiUse: { tryon: { provider: 'muse' } } });
  assert.equal(readAiSettings(s, 'tryon').provider, 'muse');

  applyAiPatch(s, { aiUse: { tryon: { provider: 'chatgpt' } } });
  assert.equal(readAiSettings(s, 'tryon').provider, 'chatgpt');

  applyAiPatch(s, { aiUse: { tryon: { provider: 'invalid-tool' } } });
  assert.equal(readAiSettings(s, 'tryon').provider, 'chatgpt');

  applyAiPatch(s, { aiUse: { tryon: { provider: '' } } });
  assert.equal(readAiSettings(s, 'tryon').provider, '');
});

test('tryon: buildTryOnPrompt dựng prompt mặc định, kèm tỉ lệ khung hình và ghi chú thêm', () => {
  const p1 = buildTryOnPrompt({ aspectRatio: '9:16', note: 'Giữ nguyên giày trắng' });
  assert.ok(p1.includes(DEFAULT_TRYON_PROMPT));
  assert.match(p1, /Target aspect ratio: 9:16\./);
  assert.match(p1, /Additional styling notes: Giữ nguyên giày trắng/);

  const p2 = buildTryOnPrompt({ aspectRatio: 'invalid', customPrompt: 'Custom editorial try-on' });
  assert.ok(p2.startsWith('Custom editorial try-on'));
  assert.match(p2, /Target aspect ratio: 9:16\./);
  assert.doesNotMatch(p2, /Additional styling notes:/);
});

test('tryon: resolveMediaFile chặn đường dẫn độc hại và chấp nhận tệp hợp lệ trong MEDIA_DIR', () => {
  assert.throws(() => resolveMediaFile('/media/../secret.png', 'ảnh người mẫu'), /không hợp lệ/);
  assert.throws(() => resolveMediaFile('https://example.com/a.png', 'ảnh trang phục'), /không hợp lệ/);

  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const name = `test_tryon_${Date.now()}.png`;
  const file = path.join(MEDIA_DIR, name);
  fs.writeFileSync(file, Buffer.from('fake-png'));
  try {
    assert.equal(resolveMediaFile(`/media/${name}`, 'ảnh người mẫu'), file);
  } finally {
    fs.rmSync(file, { force: true });
  }
});
