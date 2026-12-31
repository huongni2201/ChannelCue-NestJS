import assert from 'node:assert/strict';
import { test } from 'node:test';

const { restoreDraft, serializeDraft } = await import('../frontend/src/features/video-studio/draft-storage.ts');
const { pipeDone } = await import('../frontend/src/features/video-studio/storyboard.ts');
const { MAY_HAVE_SENT } = await import('../shared/video-jobs.ts');

const fresh = () => ({
  projectId: 'f'.repeat(32), createType: 'product', step: 1, topic: '', targetAudience: '', painPoints: '', contentAngle: '',
  existingScript: '', reportBrief: null, selectedPains: [], selectedAngles: [], assets: [], format: '9:16', productDuration: 30,
  longTargetDuration: 90, longSceneDuration: 6, targetDuration: 30, language: 'vi', voiceId: '', voiceSpeed: 1.05,
  scriptHook: '', scriptBody: '', scriptCta: '',
  storyboardSheets: [{ sheetIndex: 0, status: 'idle' }], scenes: [], selectedSceneId: '',
  linkDraft: { url: '', mode: 'automatic', style: 'remake', lifestyleScenes: 'pexels', voice: '', secondVoice: '', previewFile: '', previewUrl: '' },
}) as never;
const scene = (over: object) => ({ id: 's1', duration: 3, narration: 'n', visualPrompt: 'v', mediaSource: 'none', status: 'idle', ...over });
const saved = (draft: object) => JSON.stringify({ v: 1, draft: { ...(fresh() as object), projectId: 'a'.repeat(32), ...draft } });

test('lưu rồi nạp lại giữ nguyên kịch bản, cảnh và clip', () => {
  const draft = { ...(fresh() as object), projectId: 'a'.repeat(32), step: 5, topic: 'Cây', scriptHook: 'H',
    finalEdit: { jobId: 'b'.repeat(32), fileName: 'final-1.mp4', status: 'generating', clips: ['v.mp4'] },
    scenes: [scene({})], storyboardSheets: [{ sheetIndex: 0, status: 'ready', fileName: 's.png', videoStatus: 'ready', videoFileName: 'v.mp4' }] } as never;
  assert.deepEqual(restoreDraft(serializeDraft(draft), fresh()), draft);
});

test('không có, hỏng, khác phiên bản hoặc mã dự án sai thì dùng bản nháp mới', () => {
  for (const raw of [null, '', '{hỏng', 'null', '[]', JSON.stringify({ v: 2, draft: {} }), saved({ projectId: '../x' })]) {
    assert.deepEqual(restoreDraft(raw, fresh()), fresh(), String(raw));
  }
});

test('bản nháp cũ thiếu trường hoặc trường sai kiểu: giữ phần đúng, phần còn lại lấy mặc định', () => {
  const restored = restoreDraft(JSON.stringify({ v: 1, draft: {
    projectId: 'a'.repeat(32), topic: 'Cây', step: 9, productDuration: '60', scenes: [null, { id: 1 }, scene({})], assets: 'x',
    storyboardSheets: [], reportBrief: { topic: 'x' }, selectedPains: [1, 'đau'],
  } }), fresh());
  assert.deepEqual(restored, { ...(fresh() as object), projectId: 'a'.repeat(32), topic: 'Cây', scenes: [scene({})], selectedPains: ['đau'] });
});

test('bản nháp cũ kiểu nhiều cảnh: cảnh đã tạo vẫn được coi là xong; kịch bản đã đổi thì vẫn phải làm lại', () => {
  const old = (hook: string) => restoreDraft(saved({ sourceMode: 'idea', imageUse: 'scenes', scriptHook: hook, scenes: [scene({})], scenesScript: JSON.stringify(['H', '', '', '', 'scenes']) }), fresh());
  assert.equal(pipeDone('scenes', old('H')), true);
  assert.equal(pipeDone('scenes', old('Khác')), false);
});

test('bản nháp cũ còn trường xuất MP4: bỏ các trường đó, giữ phần còn lại', () => {
  const restored = restoreDraft(saved({ topic: 'Cây', finalEdit: { jobId: '../x', fileName: 'f.mp4', status: 'ready', clips: [] }, musicFileName: 'm.mp3', includeSubtitles: false, exportedFile: '/files/a.mp4', logoAssetId: 'l' }), fresh());
  assert.deepEqual(restored, { ...(fresh() as object), projectId: 'a'.repeat(32), topic: 'Cây' });
});

test('đang tạo dở lúc tải lại: ảnh về chờ, video đã gửi AI thành lỗi phải xác nhận trước khi gửi lại', () => {
  const restored = restoreDraft(saved({
    scenes: [scene({ status: 'preparing', imageStatus: 'preparing', videoStatus: 'preparing' }), scene({ id: 's2', imageStatus: 'preparing', sceneImageFileName: 'i.png' })],
    storyboardSheets: [{ sheetIndex: 0, status: 'generating', videoStatus: 'generating' }, { sheetIndex: 1, status: 'generating', fileName: 'cu.png' }],
  }), fresh());
  const [a, b] = restored.scenes;
  assert.deepEqual([a.status, a.imageStatus, a.videoStatus, b.imageStatus], ['idle', 'idle', 'error', 'ready']);
  assert.ok(a.videoError?.includes(MAY_HAVE_SENT));
  const [s0, s1] = restored.storyboardSheets;
  assert.deepEqual([s0.status, s0.videoStatus, s1.status], ['idle', 'error', 'ready']);
  assert.ok(s0.videoError?.includes(MAY_HAVE_SENT));
});

test('bản nháp từ lúc bảng còn 9–25 ô: tạo lại cảnh theo khuôn mới, giữ kịch bản', () => {
  const restored = restoreDraft(saved({ step: 4, scriptHook: 'H', scenes: [scene({ tileIndex: 8, sheetIndex: 0 })],
    storyboardSheets: [{ sheetIndex: 0, status: 'ready', fileName: 's.png' }] }), fresh());
  assert.deepEqual([restored.step, restored.scriptHook, restored.scenes.length, restored.storyboardSheets.length], [1, 'H', 0, 4]);
  assert.ok(restored.storyboardSheets.every((s: { status: string }) => s.status === 'idle'));
});
