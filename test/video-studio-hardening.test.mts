// Tư liệu thiếu thì không gọi AI trả phí; lỗi dọn tệp và tắt app không làm kẹt hoặc bỏ sót việc dựng.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { startStudioApp, offBridge } from './helpers/studio-app.mts';
import { withTestDb } from './helpers/db.mts';
import { fakeVieneu } from './helpers/vieneu.mts';

const { enqueueEdit, stopAllAiEdits } = await import('../dist/backend/modules/video-studio/ai-edit.mjs');
const { jobs, PRODUCTS_DIR } = await import('../dist/backend/modules/video-studio/service.mjs');

fakeVieneu(process.env.VIDEO_STUDIO_DATA!);
const projectId = '0123456789abcdef0123456789abcdef';
after(() => fs.rmSync(path.join(PRODUCTS_DIR, projectId), { recursive: true, force: true }));

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), 'quá thời gian chờ');
};
const editor = async () => {};

test('ảnh tham chiếu được chỉ định mà thiếu tệp thì báo lỗi, không gọi AI', async (t) => {
  let asked = 0;
  const ready = () => ({ ready: true, provider: 'muse', providerLabel: 'Muse', accountLabel: '', problem: '', providers: [] });
  const media = async () => { asked++; return { buf: Buffer.from('x'), type: 'image/png', provider: 'muse' }; };
  const { base, close } = await startStudioApp({
    ...offBridge, status: ready, mediaStatus: ready, videoStatus: ready, makeMedia: media,
    ask: async () => { asked++; return { provider: 'muse', text: '{}' }; },
  });
  t.after(close);
  const post = (route: string, body: object) => fetch(`${base}/create/${route}`, {
    method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, prompt: 'p', topic: 'x', format: '9:16', scenes: [{ visualPrompt: 'v' }], ...body }),
  });
  fs.mkdirSync(path.join(PRODUCTS_DIR, projectId), { recursive: true });
  fs.writeFileSync(path.join(PRODUCTS_DIR, projectId, 'co.png'), 'x');
  const missing = ['co.png', 'missing.jpg'];
  for (const [route, body] of [
    ['scene-media', { source: 'ai-video', imageFileName: 'missing.jpg' }],
    ['scene-media', { source: 'ai-image', referenceFileNames: missing }],
    ['storyboard-sheet', { referenceFileNames: missing }],
    ['storyboard', { referenceFileNames: missing }],
    ['script', { referenceFileNames: missing }],
    ['video-prompt', { idea: 'x', referenceFileNames: missing }],
  ] as const) {
    const res = await post(route, body);
    assert.equal(res.status, 400, `${route} ${JSON.stringify(body)}`);
    assert.match((await res.json()).error, /missing\.jpg/, route);
  }
  assert.equal(asked, 0);
});

test('dọn tệp lỗi không làm việc dựng sau bị kẹt', async () => {
  const fail = async () => { throw new Error('hỏng'); };
  enqueueEdit('a'.repeat(32), editor, { description: 'a' }, { prepare: fail, discard: () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); } });
  enqueueEdit('b'.repeat(32), editor, { description: 'b' }, { prepare: fail });
  await until(() => jobs.get('b'.repeat(32)).status === 'error');
  assert.equal(jobs.get('a'.repeat(32)).status, 'error');
});

test('tắt app dừng cả việc dựng đang chạy lẫn đang chờ', async () => {
  let aborted = false, started = 0, discarded = 0;
  const prepare = (signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
    started++;
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('dừng')); });
  });
  for (const id of ['c', 'd']) enqueueEdit(id.repeat(32), editor, { description: id }, { prepare, discard: () => { discarded++; } });
  await until(() => started === 1);
  await stopAllAiEdits();
  assert.deepEqual([aborted, started, discarded], [true, 1, 2]);
  for (const id of ['c', 'd']) assert.equal(jobs.get(id.repeat(32)).status, 'stopped');
});

test('việc đang chạy không rơi khỏi danh sách khi có hơn 20 việc mới hơn', withTestDb(async () => {
  const { base, close } = await startStudioApp();
  try {
    jobs.set('e'.repeat(32), { status: 'running', logs: [] });
    for (let i = 0; i < 25; i++) jobs.set(i.toString(16).padStart(32, '0'), { status: 'completed', logs: [] });
    const { recentJobs } = await (await fetch(`${base}/results`, { headers: { 'sec-fetch-site': 'same-origin' } })).json();
    assert.ok(recentJobs.some((j: { id: string }) => j.id === 'e'.repeat(32)));
    assert.equal(recentJobs.length, 21);
    jobs.delete('e'.repeat(32));
  } finally { await close(); }
}));
