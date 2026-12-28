import assert from 'node:assert/strict';
import { test } from 'node:test';

// Workflows of the long-video flow of "Tạo video", driven with fake setters and a fake HTTP call.
const { generateLongSceneImage, generateLongSceneVideo, runLongImages, runLongVideos, runLongFull } =
  await import('../frontend/src/features/video-studio/create/long-workflow.ts');

const img = (id: string) => ({ id, kind: 'image', name: `${id}.png`, fileName: `${id}.png`, url: `/${id}.png` });
const scene = (id: string, over: Record<string, unknown> = {}) => ({ id, duration: 6, narration: `n-${id}`, visualPrompt: `v-${id}`, ...over });
let current: unknown;
const draft = (scenes: unknown[], over: Record<string, unknown> = {}) =>
  (current = { projectId: 'p1', topic: 'Chủ đề', format: '16:9', assets: [img('a1'), img('a2')], scenes, ...over }) as never;
const assets = [img('a1'), img('a2')] as never;

/** Fake deps logging every UI call in order; `reply(path, body)` decides what the HTTP call does. */
function fakes(reply: (body: Record<string, unknown>) => Promise<unknown> = async () => ({ fileName: 'x.png', url: '/x.png' })) {
  const log: [string, unknown][] = [];
  const cancel = { current: false };
  const deps = {
    request: (_path: string, body: Record<string, unknown>) => { log.push(['request', body]); return reply(body); },
    updateScene: (id: string, p: unknown) => { log.push(['scene', { id, p }]); },
    patchDraft: (p: unknown) => { log.push(['patch', p]); },
    setBusyAction: (a: string) => { log.push(['busy', a]); },
    setNotice: (n: { text: string; error?: boolean }) => { log.push(['notice', n]); },
    cancel,
    latest: () => current,
  };
  return { deps: deps as never, log, cancel, kinds: () => log.map(([k]) => k) };
}
const lastNotice = (log: [string, unknown][]) => [...log].reverse().find(([k]) => k === 'notice')![1] as { text: string; error?: boolean };

test('generateLongSceneImage: chỉ gửi ảnh tham chiếu của cảnh (hoặc tất cả khi cảnh không chọn); thành công gán media cho cảnh chưa có video', async () => {
  const f = fakes();
  const res = await generateLongSceneImage(draft([]), scene('s1', { refAssetIds: ['a2'] }) as never, assets, f.deps);
  assert.deepEqual(res, { fileName: 'x.png', url: '/x.png' });
  assert.deepEqual(f.kinds(), ['scene', 'request', 'scene']);
  assert.deepEqual((f.log[1][1] as Record<string, unknown>).referenceFileNames, ['a2.png']);
  assert.equal(((f.log[2][1] as { p: Record<string, unknown> }).p).mediaSource, 'ai-image');
  const all = fakes();
  await generateLongSceneImage(draft([]), scene('s1') as never, assets, all.deps);
  assert.deepEqual((all.log[1][1] as Record<string, unknown>).referenceFileNames, ['a1.png', 'a2.png']);
});

test('generateLongSceneImage: cảnh đã có video thì media chuyển sang ảnh mới; AI lỗi thì cảnh ở trạng thái error và trả null', async () => {
  const f = fakes();
  await generateLongSceneImage(draft([]), scene('s1', { sceneVideoFileName: 'v.mp4' }) as never, assets, f.deps);
  assert.equal((f.log[2][1] as { p: Record<string, unknown> }).p.mediaSource, 'ai-image');
  const bad = fakes(async () => { throw new Error('quá tải'); });
  assert.equal(await generateLongSceneImage(draft([]), scene('s1') as never, assets, bad.deps), null);
  assert.deepEqual(bad.log[2][1], { id: 's1', p: { imageStatus: 'error', imageError: 'quá tải', status: 'error', error: 'quá tải' } });
});

test('generateLongSceneVideo: thiếu ảnh thì báo lỗi trên cảnh và không gọi AI; thời lượng bị kẹp 5-10s', async () => {
  const f = fakes();
  assert.equal(await generateLongSceneVideo(draft([]), scene('s1') as never, undefined, f.deps), false);
  assert.deepEqual(f.kinds(), ['scene']);
  const ok = fakes(async () => ({ fileName: 'v.mp4', url: '/v.mp4', duration: 20 }));
  assert.equal(await generateLongSceneVideo(draft([]), scene('s1', { duration: 2 }) as never, 'img.png', ok.deps), true);
  assert.equal((ok.log[1][1] as Record<string, unknown>).duration, 5);
  assert.equal(((ok.log[2][1] as { p: Record<string, unknown> }).p).duration, 10);
});

test('generateLongSceneVideo: AI lỗi thì cảnh ở trạng thái error và trả false', async () => {
  const f = fakes(async () => { throw new Error('hết quota'); });
  assert.equal(await generateLongSceneVideo(draft([]), scene('s1') as never, 'img.png', f.deps), false);
  assert.deepEqual(f.log[2][1], { id: 's1', p: { videoStatus: 'error', videoError: 'hết quota', status: 'error', error: 'hết quota' } });
});

test('runLongImages: bỏ qua cảnh đã có ảnh, báo đủ khi xong, chọn từng cảnh khi chạy', async () => {
  const f = fakes();
  const d = draft([scene('s1', { sceneImageFileName: 'old.png' }), scene('s2')]);
  const map = await runLongImages(d, assets, f.deps);
  assert.deepEqual([...map], [['s1', 'old.png'], ['s2', 'x.png']]);
  assert.deepEqual(f.log.filter(([k]) => k === 'patch').map(([, p]) => p), [{ selectedSceneId: 's2' }]);
  assert.equal(f.log[0][1], 'long-images');
  assert.match(lastNotice(f.log).text, /Đã tạo xong toàn bộ 2\/2 ảnh/);
  assert.equal(f.log.filter(([k]) => k === 'busy').at(-1)![1], '');
});

test('runLongImages: có cảnh lỗi thì báo lỗi cuối lượt; bấm dừng thì không tạo thêm cảnh nào', async () => {
  const bad = fakes(async () => { throw new Error('x'); });
  await runLongImages(draft([scene('s1')]), assets, bad.deps);
  assert.equal(lastNotice(bad.log).error, true);
  assert.match(lastNotice(bad.log).text, /0\/1 scene thành công/);
  const stop = fakes(async () => { stop.cancel.current = true; return { fileName: 'x.png', url: '/x.png' }; });
  await runLongImages(draft([scene('s1'), scene('s2')]), assets, stop.deps);
  assert.equal(stop.log.filter(([k]) => k === 'request').length, 1);
  assert.match(lastNotice(stop.log).text, /Đã dừng tạo ảnh. Hiện có 1\/2/);
});

test('runLongVideos: còn cảnh chưa có ảnh thì báo lỗi và không bật busy; đủ ảnh thì tạo video cho cảnh chưa có', async () => {
  const f = fakes();
  await runLongVideos(draft([scene('s1')]), f.deps);
  assert.deepEqual(f.kinds(), ['notice']);
  assert.equal(lastNotice(f.log).error, true);
  const ok = fakes(async () => ({ fileName: 'v.mp4', url: '/v.mp4' }));
  const d = draft([scene('s1', { sceneImageFileName: 'a.png', sceneVideoFileName: 'done.mp4' }), scene('s2', { sceneImageFileName: 'b.png' })]);
  await runLongVideos(d, ok.deps);
  assert.equal(ok.log.filter(([k]) => k === 'request').length, 1);
  assert.match(lastNotice(ok.log).text, /Đã tạo xong toàn bộ 2\/2 clip/);
});

test('runLongFull: dừng trước pha video khi còn cảnh lỗi ảnh; ảnh đủ thì chạy tiếp sang video', async () => {
  const bad = fakes(async () => { throw new Error('x'); });
  await runLongFull(draft([scene('s1')]), assets, bad.deps);
  assert.match(lastNotice(bad.log).text, /Mới tạo được 0\/1 ảnh phân cảnh/);
  assert.equal(bad.log.some(([k, v]) => k === 'busy' && v === 'long-videos'), false);
  const ok = fakes(async (body) => (body.source === 'ai-image' ? { fileName: 'i.png', url: '/i.png' } : { fileName: 'v.mp4', url: '/v.mp4' }));
  await runLongFull(draft([scene('s1')]), assets, ok.deps);
  assert.equal(ok.log.some(([k, v]) => k === 'busy' && v === 'long-videos'), true);
});

test('tạo lại ảnh thì video cũ thành lỗi thời: tạo video lại, còn tệp cũ vẫn giữ', async () => {
  const f = fakes();
  await generateLongSceneImage(draft([]), scene('s1', { sceneImageFileName: 'old.png', sceneVideoFileName: 'old.mp4' }) as never, assets, f.deps);
  const patch = (f.log[2][1] as { p: Record<string, unknown> }).p;
  assert.deepEqual([patch.videoStale, patch.videoStatus, patch.mediaFileName, patch.mediaKind], [true, 'idle', 'x.png', 'image']);
  assert.equal('sceneVideoFileName' in patch, false);

  const run = fakes(async () => ({ fileName: 'new.mp4', url: '/new.mp4' }));
  await runLongVideos(draft([scene('s1', { sceneImageFileName: 'new.png', sceneVideoFileName: 'old.mp4', videoStale: true })]), run.deps);
  assert.equal(run.log.filter(([k]) => k === 'request').length, 1);
  assert.equal((run.log.filter(([k]) => k === 'scene').at(-1)![1] as { p: Record<string, unknown> }).p.videoStale, false);
});


test('đổi ảnh trong lúc đang tạo video: video làm từ ảnh cũ bị coi là lỗi thời, media vẫn là ảnh mới', async () => {
  const before = scene('s1', { sceneImageFileName: 'old.png' });
  const f = fakes(async () => {
    current = { projectId: 'p1', scenes: [scene('s1', { sceneImageFileName: 'new.png' })] };
    return { fileName: 'v.mp4', url: '/v.mp4' };
  });
  // false: lượt chạy hàng loạt không được đếm video này là đã xong.
  assert.equal(await generateLongSceneVideo(draft([before]), before as never, undefined, f.deps), false);
  const patch = (f.log.at(-1)![1] as { p: Record<string, unknown> }).p;
  assert.deepEqual([patch.videoStale, patch.videoStatus, patch.sceneVideoFileName], [true, 'idle', 'v.mp4']);
  assert.equal('mediaFileName' in patch, false);
});

test('ảnh mới về sau video: video vừa tạo từ ảnh cũ thành lỗi thời', async () => {
  const before = scene('s1', { sceneImageFileName: 'old.png' });
  const f = fakes(async () => {
    current = { projectId: 'p1', scenes: [scene('s1', { sceneImageFileName: 'old.png', sceneVideoFileName: 'v.mp4' })] };
    return { fileName: 'new.png', url: '/new.png' };
  });
  await generateLongSceneImage(draft([before]), before as never, assets, f.deps);
  const patch = (f.log.at(-1)![1] as { p: Record<string, unknown> }).p;
  assert.deepEqual([patch.videoStale, patch.videoStatus], [true, 'idle']);
});

test('runLongVideos: ảnh đổi sau pha 1 thì pha 2 gửi ảnh mới nhất', async () => {
  const run = fakes(async () => ({ fileName: 'v.mp4', url: '/v.mp4' }));
  await runLongVideos(draft([scene('s1', { sceneImageFileName: 'new.png' })]), run.deps, new Map([['s1', 'old.png']]));
  assert.equal((run.log.find(([k]) => k === 'request')![1] as Record<string, unknown>).imageFileName, 'new.png');
});
