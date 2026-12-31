import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';
import { buildTryOnPrompt, DEFAULT_TRYON_PROMPT, resizeImage, resolveMediaFile } from '../dist/backend/modules/social/ai/tryon.js';
import { MEDIA_DIR } from '../dist/backend/infrastructure/media.js';

test('tryon ưu tiên lựa chọn riêng', () => {
  const s = { aiProvider: 'gemini', aiUse: { tryon: { provider: 'muse' } } };
  applyAiPatch(s, { aiUse: { tryon: { provider: 'codex' } } });
  assert.equal(s.aiUse.tryon.provider, 'codex');
  assert.equal(readAiSettings(s, 'tryon').provider, 'codex');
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

test('tryon: resizeImage đưa cạnh ngắn về đúng độ phân giải', async () => {
  // PNG 1×2 px
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAIAAAAW4yFwAAAADklEQVR4nGP4z8DAAMQACf4B/8pEvD0AAAAASUVORK5CYII=', 'base64');
  const out = await resizeImage(png, 'image/png', 720);
  // IHDR: rộng ở byte 16, cao ở byte 20
  assert.deepEqual([out.readUInt32BE(16), out.readUInt32BE(20)], [720, 1440]);
});
