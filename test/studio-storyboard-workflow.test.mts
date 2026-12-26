import assert from 'node:assert/strict';
import { test } from 'node:test';

// Workflow "tạo danh sách cảnh" of "Tạo video", driven with fake setters and a fake HTTP call (no React, no bundler).
const { generateStoryboard } = await import('../frontend/src/features/video-studio/create/storyboard-workflow.ts');

const img = (id: string) => ({ id, kind: 'image', name: `${id}.png`, fileName: `${id}.png`, url: `/files/${id}.png` });
const draft = (over: Record<string, unknown> = {}) => ({
  projectId: 'p1', createType: 'product', topic: 'Cây cảnh mini', scriptHook: '', scriptBody: '', scriptCta: '', existingScript: '',
  sourceMode: 'idea', painPoints: '', contentAngle: '', targetAudience: '', reportBrief: null, productDuration: 30, format: '9:16',
  longSceneDuration: 6, longTargetDuration: 60, assets: [img('a1')], scenes: [], storyboardSheets: [], ...over,
}) as never;

/** Fake deps that log every UI call in order. */
function fakes(opts: { isProduct?: boolean; canAi?: boolean; reply?: () => Promise<unknown> } = {}) {
  const log: [string, unknown][] = [];
  const deps = {
    isProduct: opts.isProduct ?? true,
    canAi: opts.canAi ?? false,
    latest: () => draft(),
    requestScenes: (body: unknown) => { log.push(['request', body]); return (opts.reply ?? (async () => ({ scenes: [] })))(); },
    patchDraft: (p: unknown) => { log.push(['patch', p]); },
    showScenes: (s: unknown[]) => { log.push(['scenes', s]); },
    setBusyAction: (a: string) => { log.push(['busy', a]); },
    setNotice: (n: { text: string }) => { log.push(['notice', n.text]); },
    fail: (t: string) => { log.push(['fail', t]); return t; },
  };
  return { deps: deps as never, log, kinds: () => log.map(([k]) => k) };
}

test('sản phẩm không có ảnh mẫu: báo lỗi, không đổi gì khác', async () => {
  const f = fakes();
  const err = await generateStoryboard(draft({ assets: [] }), f.deps);
  assert.match(err, /ít nhất 1 ảnh mẫu/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('không có kịch bản, chủ đề hay báo cáo: báo lỗi', async () => {
  const f = fakes();
  const err = await generateStoryboard(draft({ topic: '  ' }), f.deps);
  assert.match(err, /Nhập chủ đề hoặc viết kịch bản/);
  assert.deepEqual(f.kinds(), ['fail']);
});

test('kịch bản dán sẵn, không có AI: lưu hook/body/cta vào bản nháp rồi hiện cảnh cục bộ', async () => {
  const f = fakes();
  const err = await generateStoryboard(draft({ topic: '', sourceMode: 'script', existingScript: 'A\nB\nC' }), f.deps);
  assert.equal(err, '');
  assert.deepEqual(f.kinds(), ['patch', 'scenes', 'notice']);
  assert.deepEqual(f.log[0][1], { scriptHook: 'A', scriptBody: 'B', scriptCta: 'C' });
  assert.equal((f.log[1][1] as unknown[]).length, 16, '30s = bảng 4x4');
  assert.match(f.log[2][1] as string, /chế độ cục bộ/);
});

test('AI trả cảnh: bận -> báo đang chạy -> gọi API với kịch bản đã chọn -> hiện cảnh AI -> báo xong -> hết bận', async () => {
  const f = fakes({ canAi: true, reply: async () => ({ scenes: [{ id: 's1', duration: 2, narration: 'n', visualPrompt: 'v' }] }) });
  const err = await generateStoryboard(draft({ scriptHook: ' Hook ', scriptBody: 'Thân' }), f.deps);
  assert.equal(err, '');
  assert.deepEqual(f.kinds(), ['busy', 'notice', 'request', 'scenes', 'notice', 'busy']);
  assert.deepEqual([f.log[0][1], f.log[5][1]], ['storyboard', '']);
  const body = f.log[2][1] as Record<string, unknown>;
  assert.deepEqual([body.hook, body.body, body.cta, body.targetDuration, body.referenceFileNames], ['Hook', 'Thân', '', 30, ['a1.png']]);
  assert.deepEqual((f.log[3][1] as { id: string }[]).map((s) => s.id), ['s1']);
});

test('AI trả rỗng: dùng cảnh cục bộ (video dài gắn mọi ảnh mẫu)', async () => {
  const f = fakes({ canAi: true, isProduct: false });
  const err = await generateStoryboard(draft({ createType: 'long', assets: [img('a1'), img('a2')] }), f.deps);
  assert.equal(err, '');
  const scenes = f.log[3][1] as { refAssetIds: string[] }[];
  assert.ok(scenes.length >= 4);
  assert.ok(scenes.every((s) => s.refAssetIds.join() === 'a1,a2'));
});

test('AI lỗi: vẫn hiện cảnh cục bộ, hết bận rồi mới báo lỗi và trả lỗi cho pipeline', async () => {
  const f = fakes({ canAi: true, reply: async () => { throw new Error('hết hạn mức'); } });
  const err = await generateStoryboard(draft(), f.deps);
  assert.match(err, /AI chia cảnh lỗi \(hết hạn mức\)/);
  assert.deepEqual(f.kinds(), ['busy', 'notice', 'request', 'scenes', 'busy', 'fail']);
  assert.equal((f.log[3][1] as unknown[]).length, 16);
});
