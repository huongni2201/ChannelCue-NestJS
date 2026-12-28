import assert from 'node:assert/strict';
import { test } from 'node:test';

// Pure rules of the "Tạo video" page, loaded straight from the TypeScript source (no bundler, no React).
const { productSpec, PRODUCT_DURATIONS, pipeDone, defaultSheetsFor, buildLocalProductScenes, buildLocalLongScenes, buildLocalScenes, hasReportContent, splitScript, storyboardScript, mapAiScenes, editedClips } =
  await import('../frontend/src/features/video-studio/storyboard.ts');

const draft = (over: Record<string, unknown> = {}) => ({
  topic: 'Cây cảnh mini', scriptHook: '', scriptBody: '', scriptCta: '', existingScript: '', sourceMode: 'idea',
  painPoints: '', contentAngle: '', targetAudience: '', reportBrief: null, productDuration: 30, scenes: [], storyboardSheets: [],
  longSceneDuration: 6, longTargetDuration: 60, exportedFile: '', ...over,
}) as never;

test('productSpec: 10/15s dùng bảng 3x3, 30s bảng 4x4, 60s bảng 5x5, mỗi loại một bảng', () => {
  assert.deepEqual([10, 15, 30, 60].map((sec) => productSpec(sec as never).scenes), [9, 9, 16, 25]);
  assert.ok(PRODUCT_DURATIONS.every((d) => d.sheets === 1 && d.scenes === d.scenesPerSheet));
  assert.equal(productSpec(999 as never).sec, 30, 'thời lượng lạ rơi về 30s');
});

test('buildLocalProductScenes: đủ số cảnh, id không trùng, ô xếp đúng trong bảng', () => {
  const scenes = buildLocalProductScenes(draft());
  assert.equal(scenes.length, 16);
  assert.equal(new Set(scenes.map((s) => s.id)).size, 16);
  assert.deepEqual(scenes.map((s) => s.tileIndex), [...Array(16).keys()]);
  assert.ok(scenes.every((s) => s.sheetIndex === 0 && s.status === 'idle'));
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
  assert.equal(pipeDone('export', draft({ exportedFile: 'a.mp4' })), true);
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
  const old = { productDuration: 30, scriptHook: 'giữ', scenes: [{ id: 's1' }], scenesScript: 'k', selectedSceneId: 's1', logoAssetId: 'l',
    storyboardSheets: [{ sheetIndex: 0, status: 'ready', videoFileName: 'cu.mp4' }], musicFileName: 'm.mp3', musicLabel: 'm', exportedFile: '/files/a.mp4' };
  assert.deepEqual({ ...old, ...projectFilesReset(old as never) }, {
    productDuration: 30, scriptHook: 'giữ', scenes: [], scenesScript: undefined, selectedSceneId: '', logoAssetId: '',
    storyboardSheets: [{ sheetIndex: 0, status: 'idle' }], musicFileName: '', musicLabel: '', exportedFile: '',
  });
});

test('editedClips: xuất bằng bản dựng khi mọi bảng đã dựng xong và không chọn bản gốc', () => {
  const sheet = (editStatus: string) => ({ sheetIndex: 0, status: 'ready', editStatus, editFileName: 'edit-a.mp4' });
  assert.deepEqual(editedClips(draft({ storyboardSheets: [sheet('ready')] })), ['edit-a.mp4']);
  assert.equal(editedClips(draft({ storyboardSheets: [sheet('generating')] })), null);
  assert.equal(editedClips(draft({ storyboardSheets: [sheet('error')] })), null);
  assert.equal(editedClips(draft({ storyboardSheets: [sheet('ready')], useOriginalVideo: true })), null);
  assert.equal(editedClips(draft({ storyboardSheets: [] })), null);
});
