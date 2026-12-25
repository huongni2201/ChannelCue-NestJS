// ffprobe tự sập không được coi là tệp hỏng: tệp AI (đã tốn lượt) phải còn nguyên.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-probe-'));
process.env.VIDEO_STUDIO_DATA = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Giả ffprobe: mỗi ca đặt `probe` rồi mới gọi.
let probe: () => Promise<{ stdout: string }>;
const fakeExecFile = Object.assign(() => {}, { [promisify.custom]: () => probe() });
createRequire(import.meta.url)('node:child_process').execFile = fakeExecFile;
syncBuiltinESMExports();

const { saveResultFile } = await import('../dist/backend/modules/video-studio/orchestration/results.mjs');
const fails = (props: object) => () => Promise.reject(Object.assign(new Error('ffprobe'), props));
const media = { buf: Buffer.from('dữ liệu video giả'), type: 'video/mp4' };

test('ffprobe sập (mã lỗi Windows, mã âm, chết vì tín hiệu): giữ tệp, báo chưa đọc được', async () => {
  const crashes = [fails({ code: 3221225477 }), fails({ code: -1073741819 }), () => Promise.resolve({ stdout: '' })];
  for (const [i, crash] of crashes.entries()) {
    probe = crash;
    const saved = await saveResultFile('1'.repeat(32), `job${i}`, media);
    assert.equal(saved.info, 'unrunnable');
    assert.ok(fs.existsSync(path.join(tmp, 'products', '1'.repeat(32), saved.fileName)));
  }
});

test('ffprobe chê tệp (mã 1): vẫn là tệp hỏng và không giữ lại', async () => {
  probe = fails({ code: 1 });
  await assert.rejects(saveResultFile('2'.repeat(32), 'job', media), /hỏng/);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'products', '2'.repeat(32))), []);
});
