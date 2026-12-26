import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// CC-010 (same paid AI request sent twice) and CC-011 (late AI result written into another project),
// driven with fake setters and a fake HTTP call.
const { generateLongSceneVideo, runLongVideos } = await import('../frontend/src/features/video-studio/create/long-workflow.ts');
const { generateStoryboardSheet, generateSheetVideo } = await import('../frontend/src/features/video-studio/create/generation-workflows.ts');
const { generateStoryboard } = await import('../frontend/src/features/video-studio/create/storyboard-workflow.ts');

type Draft = Record<string, any>;
const scene = (id: string) => ({ id, duration: 6, narration: id, visualPrompt: id, motionPrompt: '', sceneImageFileName: `${id}.png` });
const baseDraft = (over: Draft = {}): Draft => ({
  projectId: 'A', createType: 'long', sourceMode: 'topic', topic: 'x', format: '16:9', productDuration: 15,
  longTargetDuration: 60, longSceneDuration: 6, scriptHook: 'h', scriptBody: 'b', scriptCta: 'c',
  assets: [{ id: 'a1', kind: 'image', name: 'a', fileName: 'a.png', url: '/a.png' }],
  scenes: [scene('s1'), scene('s2')],
  storyboardSheets: [{ fileName: 'sheet.png' }, {}],
  ...over,
});

/** A draft that fake setters really update, and an HTTP call that stays open until the test answers it. */
function harness(initial: Draft = baseDraft()) {
  let draft = initial;
  const sent: { body: Draft; resolve: (v: unknown) => void }[] = [];
  const writes: string[] = [];
  const deps = {
    request: (_path: string, body: Draft) => new Promise((resolve) => sent.push({ body, resolve })),
    latest: () => draft,
    updateScene: (id: string, patch: Draft) => {
      writes.push(`scene:${id}`);
      draft = { ...draft, scenes: draft.scenes.map((s: Draft) => (s.id === id ? { ...s, ...patch } : s)) };
    },
    updateSheet: (i: number) => { writes.push(`sheet:${i}`); },
    applySheetResult: (i: number) => { writes.push(`apply:${i}`); },
    showScenes: () => { writes.push('scenes'); },
    patchDraft: () => {},
    setBusyAction: () => {},
    setNotice: () => {},
    fail: (text: string) => text,
    cancel: { current: false },
    canAi: true,
    isProduct: false,
    requestScenes: (body: Draft) => deps.request('storyboard', body) as Promise<{ scenes: never[] }>,
  };
  return {
    deps: deps as never, sent, writes,
    get draft() { return draft as never; },
    switchProject() { draft = baseDraft({ projectId: 'B' }); },
  };
}
const tick = () => new Promise((r) => setImmediate(r));
const video = { fileName: 'v.mp4', url: '/v.mp4' };

test('CC-010: đang chạy tất cả, bấm tạo video cảnh 2 thì cảnh 2 chỉ gửi một lần', async () => {
  const h = harness();
  const loop = runLongVideos(h.draft, h.deps);
  await tick();
  const single = generateLongSceneVideo(h.draft, scene('s2') as never, undefined, h.deps);
  await tick();
  h.sent[0].resolve(video);
  await tick();
  h.sent.slice(1).forEach((r) => r.resolve(video));
  await Promise.all([loop, single]);
  assert.deepEqual(h.sent.map((r) => r.body.imageFileName), ['s1.png', 's2.png']);
});

test('CC-010: cảnh đã xong trước khi vòng lặp tới thì không gửi lại', async () => {
  const h = harness();
  const loop = runLongVideos(h.draft, h.deps);
  await tick();
  const single = generateLongSceneVideo(h.draft, scene('s2') as never, undefined, h.deps);
  await tick();
  h.sent[1].resolve(video);
  await single;
  h.sent[0].resolve(video);
  await tick();
  h.sent.slice(2).forEach((r) => r.resolve(video));
  await loop;
  assert.equal(h.sent.length, 2);
});

test('CC-010: bấm hai lần tạo video bảng khi đang chạy chỉ gửi một lần', async () => {
  const h = harness();
  const first = generateSheetVideo(h.draft, 0, h.deps);
  const second = generateSheetVideo(h.draft, 0, h.deps);
  await tick();
  assert.equal(h.sent.length, 1);
  h.sent[0].resolve(video);
  assert.deepEqual(await Promise.all([first, second]), ['', '']);
});

test('CC-011: đổi dự án khi AI đang chạy thì dự án mới không đổi và vòng lặp dừng', async () => {
  const h = harness();
  const loop = runLongVideos(h.draft, h.deps);
  await tick();
  h.switchProject();
  h.writes.length = 0;
  h.sent[0].resolve(video);
  await loop;
  assert.deepEqual(h.writes, []);
  assert.equal(h.sent.length, 1);
});

for (const [name, start, reply] of [
  ['video bảng', (h: ReturnType<typeof harness>) => generateSheetVideo(h.draft, 0, h.deps), video],
  ['ảnh bảng', (h: ReturnType<typeof harness>) => generateStoryboardSheet(h.draft, 0, h.deps), { sheetIndex: 0, tiles: [] }],
  ['danh sách cảnh', (h: ReturnType<typeof harness>) => generateStoryboard(h.draft, h.deps), { scenes: [] }],
] as const) {
  test(`CC-011: ${name} trả về sau khi đổi dự án thì bị bỏ`, async () => {
    const h = harness();
    const run = start(h);
    await tick();
    h.switchProject();
    h.writes.length = 0;
    h.sent[0].resolve(reply);
    assert.match(await run, /Dự án đã đổi/);
    assert.deepEqual(h.writes, []);
  });
}

test('CC-010: server từ chối yêu cầu tạo video y hệt đang chạy', async (t) => {
  const { startStudioApp } = await import('./helpers/studio-app.mts');
  const ready = () => ({ ready: true, provider: 'muse', providerLabel: 'Muse', accountLabel: 'test', problem: '' });
  const calls: (() => void)[] = [];
  const bridge = {
    ask: async () => '',
    status: ready,
    videoStatus: ready,
    makeMedia: () => new Promise((resolve) => calls.push(() => resolve({ buf: Buffer.from('v'), type: 'video/mp4', provider: 'muse' }))),
  };
  const { base, close } = await startStudioApp(bridge);
  const projectId = 'fedcba9876543210fedcba9876543210';
  t.after(async () => {
    calls.forEach((done) => done());
    await close();
    fs.rmSync(path.resolve(import.meta.dirname, '..', 'backend/modules/video-studio/products', projectId), { recursive: true, force: true });
  });
  const send = () => fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, source: 'ai-video', prompt: 'p', format: '16:9', duration: 6 }),
  });
  const until = async (n: number) => { while (calls.length < n) await new Promise((r) => setTimeout(r, 5)); };

  const first = send();
  await until(1);
  assert.equal((await send()).status, 409);
  assert.equal(calls.length, 1);
  calls[0]();
  assert.equal((await first).status, 200);
  // Xong rồi thì tạo lại được.
  const again = send();
  await until(2);
  calls[1]();
  assert.equal((await again).status, 200);
});
