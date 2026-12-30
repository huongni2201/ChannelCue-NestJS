import assert from 'node:assert/strict';
import { test } from 'node:test';

// Workflows "viết kịch bản", "ảnh storyboard của bảng" và "video của bảng" of "Tạo video", driven with fake setters and a fake HTTP call.
const { startFinalEdit, generateScript, generateStoryboardSheet, generateSheetVideo } = await import('../frontend/src/features/video-studio/create/generation-workflows.ts');

const img = (id: string) => ({ id, kind: 'image', name: `${id}.png`, fileName: `${id}.png`, url: `/files/${id}.png` });
const scene = (id: string) => ({ id, duration: 5, narration: `n-${id}`, visualPrompt: `v-${id}`, motionPrompt: `m-${id}` });
const draft = (over: Record<string, unknown> = {}) => ({
  projectId: 'p1', createType: 'product', topic: 'Cây cảnh mini', existingScript: '', sourceMode: 'idea', painPoints: '', contentAngle: '',
  targetAudience: '', productDuration: 30, longTargetDuration: 60, longSceneDuration: 6, format: '9:16', resolution: 720, language: 'vi',
  assets: [img('a1')], scenes: [scene('s1'), scene('s2')], storyboardSheets: [{ fileName: 'sheet0.png' }], ...over,
}) as never;

/** Fake deps that log every UI call in order; `reply` decides what the HTTP call does. */
function fakes(opts: { canAi?: boolean; isProduct?: boolean; reply?: () => Promise<unknown>; latest?: () => unknown } = {}) {
  const log: [string, unknown][] = [];
  const deps = {
    isProduct: opts.isProduct ?? true,
    canAi: opts.canAi ?? true,
    latest: opts.latest ?? (() => draft()),
    request: (path: string, body: unknown) => { log.push(['request', { path, body }]); return (opts.reply ?? (async () => ({})))(); },
    patchDraft: (p: unknown) => { log.push(['patch', p]); },
    setBusyAction: (a: string) => { log.push(['busy', a]); },
    setNotice: (n: { text: string }) => { log.push(['notice', n.text]); },
    updateSheet: (i: number, p: unknown) => { log.push(['sheet', { i, p }]); },
    applySheetResult: (i: number, r: unknown, photos?: string[]) => { log.push(['apply', { i, r, photos }]); },
    fail: (t: string) => { log.push(['fail', t]); return t; },
  };
  return { deps: deps as never, log, kinds: () => log.map(([k]) => k) };
}

test('generateScript: sản phẩm không có ảnh mẫu, chưa cấu hình AI hay thiếu chủ đề: báo lỗi và không đổi gì khác', async () => {
  let f = fakes();
  assert.match(await generateScript(draft({ assets: [] }), f.deps), /ít nhất 1 ảnh/);
  assert.deepEqual(f.kinds(), ['fail']);
  f = fakes({ canAi: false });
  assert.match(await generateScript(draft(), f.deps), /Chưa cấu hình AI/);
  assert.deepEqual(f.kinds(), ['fail']);
  f = fakes();
  assert.match(await generateScript(draft({ topic: ' ' }), f.deps), /Nhập tên sản phẩm/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('generateScript: thành công thì busy → notice → request → patch kịch bản → notice → hết busy', async () => {
  const d = draft({ sourceMode: 'script', existingScript: 'dán sẵn' });
  const f = fakes({ latest: () => d, reply: async () => ({ hook: 'H', body: 'B', cta: 'C' }) });
  assert.equal(await generateScript(d, f.deps), '');
  assert.deepEqual(f.kinds(), ['busy', 'notice', 'request', 'patch', 'notice', 'busy']);
  const req = f.log[2][1] as { path: string; body: Record<string, unknown> };
  assert.equal(req.path, 'create/script');
  assert.equal(req.body.existingScript, 'dán sẵn');
  assert.equal(req.body.targetDuration, 30);
  assert.deepEqual(req.body.referenceFileNames, ['a1.png']);
  assert.deepEqual(f.log[3][1], { scriptHook: 'H', scriptBody: 'B', scriptCta: 'C' });
  assert.deepEqual(f.log[5], ['busy', '']);
});

test('generateScript: người dùng sửa nội dung trong lúc AI viết: không ghi đè bản nháp', async () => {
  for (const edit of [{ scriptHook: 'tự viết' }, { topic: 'Chủ đề từ báo cáo' }, { projectId: 'p2' }]) {
    const f = fakes({ latest: () => draft(edit), reply: async () => ({ hook: 'H', body: 'B', cta: 'C' }) });
    assert.match(await generateScript(draft(), f.deps), /không được áp dụng/);
    assert.deepEqual(f.kinds(), ['busy', 'notice', 'request', 'busy', 'fail']);
  }
});

test('generateScript: video dài dùng longTargetDuration, nguồn ý tưởng thì không gửi kịch bản có sẵn; AI lỗi thì hết busy rồi mới fail', async () => {
  const long = draft({ createType: 'long', existingScript: 'bỏ qua' });
  let f = fakes({ isProduct: false, latest: () => long, reply: async () => ({ hook: '', body: '', cta: '' }) });
  await generateScript(long, f.deps);
  const body = (f.log.find(([k]) => k === 'request')![1] as { body: Record<string, unknown> }).body;
  assert.equal(body.targetDuration, 60);
  assert.equal(body.existingScript, '');
  f = fakes({ reply: async () => { throw new Error('hết quota'); } });
  assert.equal(await generateScript(draft(), f.deps), 'hết quota');
  assert.deepEqual(f.kinds(), ['busy', 'notice', 'request', 'busy', 'fail']);
});

test('generateStoryboardSheet: thiếu ảnh mẫu, chưa cấu hình AI ảnh, hoặc bảng chưa có cảnh: báo lỗi sớm', async () => {
  let f = fakes();
  assert.match(await generateStoryboardSheet(draft({ assets: [] }), 0, f.deps), /Cần ít nhất 1 ảnh/);
  f = fakes({ canAi: false });
  assert.match(await generateStoryboardSheet(draft(), 0, f.deps), /Cần cấu hình AI/);
  f = fakes();
  assert.match(await generateStoryboardSheet(draft({ scenes: [] }), 0, f.deps), /Chưa có cảnh cho Bảng 1/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('generateStoryboardSheet: thành công thì đánh dấu generating trước khi gọi, rồi apply kết quả và hết busy', async () => {
  const result = { sheetIndex: 0, sheetFileName: 'sh.png', sheetUrl: '/sh.png', tiles: [] };
  const f = fakes({ reply: async () => result });
  assert.equal(await generateStoryboardSheet(draft(), 0, f.deps), '');
  assert.deepEqual(f.kinds(), ['busy', 'sheet', 'notice', 'request', 'apply', 'notice', 'busy']);
  assert.deepEqual(f.log[1][1], { i: 0, p: { status: 'generating', error: undefined } });
  const req = f.log[3][1] as { path: string; body: { scenes: unknown[]; gridSize: unknown } };
  assert.equal(req.path, 'create/storyboard-sheet');
  assert.equal(req.body.scenes.length, 2);
  assert.equal(f.log[4][1] && (f.log[4][1] as { r: unknown }).r, result);
});

test('generateStoryboardSheet: nhiều cảnh khác nhau thì mỗi cảnh kèm đúng ảnh của nó, kể cả bảng sau', async () => {
  const d = draft({ imageUse: 'scenes', assets: [img('a1'), img('a2')], scenes: Array.from({ length: 8 }, (_, i) => ({ ...scene(`s${i}`), ...(i === 5 && { refAssetIds: ['a1'] }) })) });
  const f = fakes({ reply: async () => ({}) });
  assert.equal(await generateStoryboardSheet(d, 1, f.deps), '');
  const { body } = f.log.find(([k]) => k === 'request')![1] as { body: { imageUse: string; scenes: { refFileName?: string }[] } };
  assert.equal(body.imageUse, 'scenes');
  assert.deepEqual(body.scenes.map((s) => s.refFileName), ['a2.png', 'a1.png', 'a2.png', 'a2.png']);
  assert.deepEqual((f.log.find(([k]) => k === 'apply')![1] as { photos: string[] }).photos, ['a2.png', 'a1.png', 'a2.png', 'a2.png'], 'bảng nhớ ảnh đã dùng');
});

test('generateStoryboardSheet: AI lỗi thì bảng ở trạng thái error, hết busy rồi mới fail', async () => {
  const f = fakes({ reply: async () => { throw new Error('timeout'); } });
  assert.match(await generateStoryboardSheet(draft(), 0, f.deps), /Bảng 1 gặp lỗi: timeout/);
  assert.deepEqual(f.kinds(), ['busy', 'sheet', 'notice', 'request', 'sheet', 'busy', 'fail']);
  assert.deepEqual(f.log[4][1], { i: 0, p: { status: 'error', error: 'timeout' } });
});

test('generateSheetVideo: chưa cấu hình AI video hoặc bảng chưa có ảnh storyboard: báo lỗi sớm', async () => {
  let f = fakes({ canAi: false });
  assert.match(await generateSheetVideo(draft(), 0, f.deps), /Chưa cấu hình Browser AI/);
  f = fakes();
  assert.match(await generateSheetVideo(draft({ storyboardSheets: [{}] }), 0, f.deps), /Bảng 1 chưa có ảnh storyboard/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('generateSheetVideo: ảnh của cảnh đã đổi thì không gửi bảng ảnh cũ', async () => {
  const f = fakes();
  const d = draft({ imageUse: 'scenes', storyboardSheets: [{ status: 'ready', fileName: 'sheet0.png', photos: ['cu.png', 'cu.png'] }] });
  assert.match(await generateSheetVideo(d, 0, f.deps), /Bước 3/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('generateSheetVideo: thành công thì lưu video vào bảng; AI lỗi thì bảng ở trạng thái lỗi video', async () => {
  let f = fakes({ reply: async () => ({ fileName: 'v.mp4', url: '/v.mp4' }) });
  assert.equal(await generateSheetVideo(draft(), 0, f.deps), '');
  assert.deepEqual(f.kinds(), ['busy', 'sheet', 'notice', 'request', 'sheet', 'notice', 'busy']);
  assert.deepEqual(f.log[4][1], { i: 0, p: { videoFileName: 'v.mp4', videoUrl: '/v.mp4', videoStatus: 'ready', videoError: undefined } });
  const body = (f.log[3][1] as { body: { sheetFileName: string; scenes: { motionPrompt: string }[] } }).body;
  assert.equal(body.sheetFileName, 'sheet0.png');
  assert.equal(body.scenes[0].motionPrompt, 'm-s1');

  f = fakes({ reply: async () => { throw new Error('quá tải'); } });
  assert.match(await generateSheetVideo(draft(), 0, f.deps), /Video Bảng 1 gặp lỗi: quá tải/);
  assert.deepEqual(f.kinds(), ['busy', 'sheet', 'notice', 'request', 'sheet', 'busy', 'fail']);
  assert.deepEqual(f.log[4][1], { i: 0, p: { videoStatus: 'error', videoError: 'quá tải' } });
});

const boards = (...names: string[]) => names.map((videoFileName) => ({ videoStatus: 'ready', videoFileName }));
const clips = ['v1.mp4', 'v2.mp4'];
const ready = (over: Record<string, unknown> = {}) => draft({ productDuration: 15, storyboardSheets: boards(...clips), ...over });
const paths = (log: [string, unknown][]) => log.filter(([k]) => k === 'request').map(([, r]) => (r as { path: string }).path);

test('startFinalEdit: giao mọi clip một lượt theo thứ tự, bấm hai lần chỉ gửi một lượt', async () => {
  const d = ready({ voiceId: 'Thục Đoan' });
  let f = fakes({ latest: () => d, reply: async () => ({ editJobId: 'j2', editFileName: 'final-2.mp4' }) });
  assert.deepEqual(await Promise.all([startFinalEdit(d, true, f.deps), startFinalEdit(d, true, f.deps)]), ['', '']);
  assert.deepEqual(f.kinds(), ['request', 'patch', 'notice']);
  const req = f.log[0][1] as { path: string; body: { videoFileNames: string[]; brief: { voice: string } } };
  assert.equal(req.body.brief.voice, 'Thục Đoan');
  assert.equal((req.body as { resolution?: number }).resolution, 720);
  assert.deepEqual([req.path, req.body.videoFileNames], ['create/final-edit', clips]);
  assert.deepEqual(f.log[1][1], { finalEdit: { jobId: 'j2', fileName: 'final-2.mp4', status: 'generating', clips, resolution: 720 } });

  f = fakes({ latest: () => d, reply: async () => { throw new Error('hỏng'); } });
  assert.match(await startFinalEdit(d, true, f.deps), /hỏng/);
  assert.deepEqual(f.kinds(), ['request', 'fail'], 'gửi lỗi: giữ bản dựng đang có');

  f = fakes();
  assert.match(await startFinalEdit(ready({ storyboardSheets: boards('v1.mp4') }), true, f.deps), /đủ video/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('startFinalEdit: lượt đang dựng đúng clip thì để yên, clip đã đổi thì dừng lượt cũ', async () => {
  const running = (names: string[]) => ready({ finalEdit: { jobId: 'cu', fileName: 'final-1.mp4', status: 'generating', clips: names } });
  let f = fakes();
  assert.equal(await startFinalEdit(running(clips), false, f.deps), '');
  assert.deepEqual(f.kinds(), []);

  const d = running(['cu.mp4', 'v2.mp4']);
  f = fakes({ latest: () => d, reply: async () => ({ editJobId: 'moi', editFileName: 'final-2.mp4' }) });
  assert.equal(await startFinalEdit(d, false, f.deps), '');
  assert.deepEqual(paths(f.log), ['create/final-edit', 'jobs/cu/stop']);
});

test('startFinalEdit: đã sang dự án khác trong lúc gửi thì dừng lượt vừa xếp', async () => {
  const f = fakes({ latest: () => ready({ projectId: 'p2' }), reply: async () => ({ editJobId: 'j3', editFileName: 'e.mp4' }) });
  assert.notEqual(await startFinalEdit(ready(), true, f.deps), '');
  assert.deepEqual(paths(f.log), ['create/final-edit', 'jobs/j3/stop']);
  assert.ok(!f.kinds().includes('patch'));
});
