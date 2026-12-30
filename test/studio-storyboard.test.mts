import assert from 'node:assert/strict';
import { test } from 'node:test';

// Pure rules of the "Tạo video" page, loaded straight from the TypeScript source (no bundler, no React).
const { productSpec, PRODUCT_DURATIONS, pipeDone, defaultSheetsFor, buildLocalProductScenes, buildLocalLongScenes, buildLocalScenes, hasReportContent, splitScript, storyboardScript, mapAiScenes, scenePhotos, sheetStale } =
  await import('../frontend/src/features/video-studio/storyboard.ts');

const draft = (over: Record<string, unknown> = {}) => ({
  topic: 'Cây cảnh mini', scriptHook: '', scriptBody: '', scriptCta: '', existingScript: '', sourceMode: 'idea',
  painPoints: '', contentAngle: '', targetAudience: '', reportBrief: null, productDuration: 30, scenes: [], storyboardSheets: [],
  longSceneDuration: 6, longTargetDuration: 60, exportedFile: '', ...over,
}) as never;

test('productSpec: chia thành clip 7,5–10 giây, mỗi clip một bảng 2x2', () => {
  assert.deepEqual([10, 15, 30, 60].map((sec) => productSpec(sec as never).scenes), [4, 8, 16, 32]);
  assert.ok(PRODUCT_DURATIONS.every((d) => d.sec / d.sheets >= 7.5 && d.sec / d.sheets <= 10 && d.scenes === d.sheets * 4));
  assert.equal(productSpec(999 as never).sec, 30, 'thời lượng lạ rơi về 30s');
});

test('buildLocalProductScenes: đủ số cảnh, id không trùng, ô xếp đúng trong bảng', () => {
  const scenes = buildLocalProductScenes(draft());
  assert.equal(scenes.length, 16);
  assert.equal(new Set(scenes.map((s) => s.id)).size, 16);
  assert.deepEqual(scenes.map((s) => s.sheetIndex), [...Array(16).keys()].map((i) => Math.floor(i / 4)));
  assert.deepEqual(scenes.map((s) => s.tileIndex), [...Array(16).keys()].map((i) => i % 4));
  assert.ok(scenes.every((s) => s.status === 'idle'));
});

test('đổi ảnh của cảnh sau khi có bảng ảnh: bảng đó, video và bản dựng phải làm lại', () => {
  const photo = (id: string) => ({ id, kind: 'image', fileName: `${id}.png` });
  const made = (over: Record<string, unknown> = {}) => draft({
    imageUse: 'scenes', productDuration: 15, assets: [photo('a'), photo('b')], scenes: Array.from({ length: 8 }, () => ({ refAssetIds: ['a'] })),
    storyboardSheets: [0, 1].map((sheetIndex) => ({ sheetIndex, status: 'ready', photos: Array(4).fill('a.png'), videoStatus: 'ready', videoFileName: `v${sheetIndex}.mp4` })),
    finalEdit: { status: 'ready', clips: ['v0.mp4', 'v1.mp4'] }, ...over,
  });
  const done = (d: never) => (['sheets', 'videos', 'edit'] as const).map((id) => pipeDone(id, d));
  assert.deepEqual(done(made()), [true, true, true]);
  const changed = made({ scenes: Array.from({ length: 8 }, (_, i) => ({ refAssetIds: [i === 5 ? 'b' : 'a'] })) });
  assert.deepEqual([sheetStale(changed, 0), sheetStale(changed, 1)], [false, true]);
  assert.deepEqual(done(changed), [false, false, false]);
  // Bảng tự tải lên hoặc từ bản nháp cũ không ghi ảnh đã dùng: giữ nguyên.
  const unknown = made({ assets: [photo('b')], storyboardSheets: [0, 1].map((sheetIndex) => ({ sheetIndex, status: 'ready', videoStatus: 'ready', videoFileName: `v${sheetIndex}.mp4` })) });
  assert.deepEqual(done(unknown), [true, true, true]);
});

test('đổi độ phân giải thì bản dựng cũ không còn khớp; bản dựng chưa ghi độ phân giải thì giữ nguyên', () => {
  const edit = (resolution?: number) => pipeDone('edit', draft({ productDuration: 10, resolution: 720, finalEdit: { status: 'ready', clips: ['v.mp4'], resolution },
    storyboardSheets: [{ sheetIndex: 0, status: 'ready', videoStatus: 'ready', videoFileName: 'v.mp4' }] }));
  assert.deepEqual([edit(720), edit(1080), edit()], [true, false, true]);
});

test('buildLocalLongScenes: cảnh dài 5-10s, gắn ảnh tham chiếu, tối thiểu 4 cảnh', () => {
  const scenes = buildLocalLongScenes(draft({ scriptHook: 'Mở đầu', scriptBody: 'Ý 1\nÝ 2', scriptCta: 'Mua ngay', longSceneDuration: 99 }), ['ref1']);
  assert.ok(scenes.length >= 4);
  assert.ok(scenes.every((s) => s.duration === 10 && s.refAssetIds?.[0] === 'ref1'));
  assert.equal(scenes[0].narration, 'Mở đầu');
});

test('pipeDone: từng bước chỉ xong khi bản nháp có đủ dữ liệu', () => {
  assert.equal(pipeDone('content', draft()), false);
  assert.equal(pipeDone('content', draft({ scriptHook: 'x' })), true);
  assert.equal(pipeDone('scenes', draft({ scenes: [{}] })), true);
  const sheets = defaultSheetsFor(30 as never);
  assert.equal(pipeDone('sheets', draft({ storyboardSheets: sheets })), false);
  assert.equal(pipeDone('sheets', draft({ storyboardSheets: sheets.map((s) => ({ ...s, status: 'ready' })) })), true);
  // Bản dựng chỉ tính là xong khi còn khớp với clip hiện tại.
  const videos = sheets.map((s, i) => ({ ...s, videoStatus: 'ready', videoFileName: `v${i}.mp4` }));
  const finalEdit = { jobId: 'j', fileName: 'f.mp4', status: 'ready', clips: ['v0.mp4', 'v1.mp4', 'v2.mp4', 'v3.mp4'] };
  assert.equal(pipeDone('edit', draft({ storyboardSheets: videos })), false);
  assert.equal(pipeDone('edit', draft({ storyboardSheets: videos, finalEdit })), true);
  assert.equal(pipeDone('edit', draft({ storyboardSheets: videos, finalEdit: { ...finalEdit, status: 'generating' } })), false);
  assert.equal(pipeDone('edit', draft({ storyboardSheets: [{ ...videos[0], videoFileName: 'moi.mp4' }, ...videos.slice(1)], finalEdit })), false);
});

test('hasReportContent chỉ đúng khi nguồn là báo cáo và có nội dung', () => {
  assert.equal(hasReportContent(draft({ sourceMode: 'report' })), false);
  assert.equal(hasReportContent(draft({ sourceMode: 'report', painPoints: 'đau' })), true);
  assert.equal(hasReportContent(draft({ sourceMode: 'idea', painPoints: 'đau' })), false);
});

test('splitScript: dòng đầu là hook, dòng cuối là CTA khi có từ 3 dòng', () => {
  assert.deepEqual(splitScript(`A
B
C
D`), { hook: 'A', body: 'B' + String.fromCharCode(10) + 'C', cta: 'D' });
  assert.deepEqual(splitScript(`A
B`), { hook: 'A', body: 'B', cta: '' });
  assert.deepEqual(splitScript('  '), { hook: '', body: '', cta: '' });
});

test('mapAiScenes: cảnh sản phẩm xếp ô theo bảng, cảnh dài kẹp 5-10s và gắn ảnh tham chiếu khớp tên', () => {
  const ai = [{ id: 'a', duration: 0, narration: 'n', visualPrompt: 'v', suggestedAssets: ['Cây'] }, { id: '', duration: 99, narration: '', visualPrompt: '' }];
  const imgs = [{ id: 'i1', name: 'cây xanh.png', kind: 'image' }, { id: 'i2', name: 'khác.png', kind: 'image' }] as never;
  const product = mapAiScenes(ai as never, draft({ productDuration: 30 }), imgs, true);
  assert.deepEqual(product.map((x) => [x.tileIndex, x.sheetIndex]), [[0, 0], [1, 0]]);
  assert.equal(product[0].duration, 1.88, 'duration 0 -> chia đều theo số cảnh');
  const long = mapAiScenes(ai as never, draft(), imgs, false) as { duration: number; refAssetIds: string[] }[];
  assert.deepEqual(long.map((x) => x.duration), [6, 10]);
  assert.deepEqual(long.map((x) => x.refAssetIds), [['i1'], ['i1', 'i2']]);
});

test('scenePhotos: giữ ảnh đã chọn, cảnh còn lại chia đều; ảnh đã xoá thì chia lại; không ảnh thì để trống', () => {
  const photos = ['a', 'b'].map((id) => ({ id, kind: 'image' }));
  const ids = (assets: unknown[], refs: (string | undefined)[]) => scenePhotos(draft({ assets, scenes: refs.map((r) => ({ refAssetIds: r && [r] })) })).map((p) => p?.id);
  const none = undefined;
  assert.deepEqual(ids(photos, [none, none, none, none]), ['a', 'a', 'b', 'b']);
  assert.deepEqual(ids([...photos, { id: 'l', kind: 'logo' }], ['b', 'x', none, none]), ['b', 'a', 'b', 'b']);
  assert.deepEqual(ids(['a', 'b', 'c'].map((id) => ({ id, kind: 'image' })), [none, none]), ['a', 'b'], 'nhiều ảnh hơn cảnh');
  assert.deepEqual(ids([], [none]), [undefined]);
});

test('mapAiScenes: nhiều cảnh khác nhau thì nhận ảnh AI chọn, bỏ tên lạ', () => {
  const imgs = [{ id: 'i1', name: 'x', fileName: 'x.png', kind: 'image' }] as never;
  const ai = [{ id: 'a', refFileName: 'x.png' }, { id: 'b', refFileName: 'la.png' }] as never;
  assert.deepEqual(mapAiScenes(ai, draft({ imageUse: 'scenes' }), imgs, true).map((s) => s.refAssetIds), [['i1'], undefined]);
  assert.deepEqual(mapAiScenes(ai, draft({ imageUse: 'item' }), imgs, true).map((s) => s.refAssetIds), [undefined, undefined]);
});

test('scriptKey: đổi sang nhiều cảnh thì cảnh cũ phải làm lại; bản nháp cũ không bị ảnh hưởng', () => {
  const old = draft({ scenes: [{}], scenesScript: JSON.stringify(['', '', '', '']) }) as object;
  assert.equal(pipeDone('scenes', { ...old, imageUse: 'item' } as never), true);
  assert.equal(pipeDone('scenes', { ...old, imageUse: 'scenes' } as never), false);
});

test('storyboardScript: ưu tiên hook/body/cta đã sửa; chỉ tách kịch bản dán khi cả ba trống và nguồn là kịch bản', () => {
  assert.deepEqual(storyboardScript(draft({ scriptHook: ' H ', sourceMode: 'script', existingScript: 'A\nB' })), { hook: 'H', body: '', cta: '', split: false });
  assert.deepEqual(storyboardScript(draft({ sourceMode: 'script', existingScript: 'A\nB\nC' })), { hook: 'A', body: 'B', cta: 'C', split: true });
  assert.deepEqual(storyboardScript(draft({ sourceMode: 'idea', existingScript: 'A\nB\nC' })), { hook: '', body: '', cta: '', split: false });
});

test('buildLocalScenes: sản phẩm theo bảng, video dài gắn mọi ảnh mẫu (bỏ logo)', () => {
  assert.equal(buildLocalScenes(draft({ assets: [] }), true).length, 16);
  const long = buildLocalScenes(draft({ assets: [{ id: 'i1', kind: 'image' }, { id: 'l', kind: 'logo' }] }), false);
  assert.ok(long.every((s) => s.refAssetIds?.join() === 'i1'));
});

test('projectFilesReset: đổi dự án (nhập link sản phẩm) bỏ mọi thứ trỏ tới tệp của dự án cũ, giữ kịch bản', async () => {
  const { projectFilesReset } = await import('../frontend/src/features/video-studio/storyboard.ts');
  const old = { productDuration: 30, scriptHook: 'giữ', scenes: [{ id: 's1' }], scenesScript: 'k', selectedSceneId: 's1',
    storyboardSheets: [{ sheetIndex: 0, status: 'ready', videoFileName: 'cu.mp4' }], finalEdit: { jobId: 'j', fileName: 'final-1.mp4', status: 'ready', clips: ['cu.mp4'] } };
  assert.deepEqual({ ...old, ...projectFilesReset(old as never) }, {
    productDuration: 30, scriptHook: 'giữ', scenes: [], scenesScript: undefined, selectedSceneId: '',
    storyboardSheets: [0, 1, 2, 3].map((sheetIndex) => ({ sheetIndex, status: 'idle' })), finalEdit: undefined, finalPost: undefined,
  });
});
