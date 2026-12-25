import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-body-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { readJsonBody } = await import('../dist/backend/modules/video-studio/create-helpers.mjs');

/** Thân yêu cầu đến thành hai gói, cắt tại byte `cut`. */
function split(text: string, cut: number) {
  const bytes = Buffer.from(text, 'utf8');
  const req = new PassThrough();
  req.write(bytes.subarray(0, cut));
  setTimeout(() => req.end(bytes.subarray(cut)), 10);
  return req;
}

test('gói tin cắt giữa một ký tự tiếng Việt: chữ vẫn nguyên', async () => {
  const text = JSON.stringify({ keywords: 'Tiếng Việt' });
  const cut = Buffer.from(text.slice(0, text.indexOf('ế')), 'utf8').length + 1;
  assert.deepEqual(await readJsonBody(split(text, cut)), { keywords: 'Tiếng Việt' });
});

test('thân quá giới hạn và JSON hỏng vẫn bị từ chối đúng mã', async () => {
  await assert.rejects(readJsonBody(split(JSON.stringify({ a: 'x'.repeat(100) }), 5), 50), { status: 413 });
  await assert.rejects(readJsonBody(split('{hỏng', 2)), { status: 400 });
});
