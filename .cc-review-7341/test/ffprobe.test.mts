import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-ffprobe-test-${process.pid}`);
const { FFPROBE, toolPath } = await import('../dist/backend/modules/social/ai/lab.js');

test('ffprobe lấy từ Remotion và gọi được theo tên như rea-video', () => {
  assert.match(FFPROBE, /@remotion[\\/]compositor-/);
  const out = execFileSync('ffprobe', ['-version'], { env: { ...process.env, PATH: toolPath() }, encoding: 'utf8' });
  assert.match(out, /^ffprobe version n?7\./);
});
