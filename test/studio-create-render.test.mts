import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Golden-master test for the "Tạo video" page: renders it server-side for every step and flow and compares the HTML with
// test/fixtures/studio-create-render.json. A refactor of frontend/src/features/video-studio/create-video.tsx must not change one byte.
// Intentional UI change? Run with UPDATE_SNAPSHOT=1 and review the diff of the fixture.
const root = path.resolve(import.meta.dirname, '..');
const fixture = path.join(root, 'test/fixtures/studio-create-render.json');

const asset = (id: string, kind: 'image' | 'video' | 'logo') => ({ id, kind, name: `${id}.png`, fileName: `${id}.png`, url: `/files/${id}.png` });
const scene = (i: number, over: Record<string, unknown> = {}) => ({
  id: `scene-${i}`, duration: 3, narration: `Lời thoại ${i}`, visualPrompt: `Cảnh ${i}`, motionPrompt: 'Chuyển động chậm',
  sheetIndex: 0, tileIndex: i, mediaSource: 'none', status: 'idle', imageStatus: 'idle', videoStatus: 'idle', refAssetIds: ['a1'], ...over,
});
const baseDraft = {
  projectId: 'project-1', createType: 'product', step: 1, sourceMode: 'idea', topic: '', targetAudience: '', painPoints: '', contentAngle: '',
  existingScript: '', reportBrief: null, selectedPains: [], selectedAngles: [], assets: [], logoAssetId: '', format: '9:16', productDuration: 30,
  longTargetDuration: 90, longSceneDuration: 6, targetDuration: 30, transitionStyle: 'auto', language: 'vi', voiceId: '', voiceSpeed: 1.05,
  musicVolume: 25, includeSubtitles: true, scriptHook: '', scriptBody: '', scriptCta: '', storyboardSheets: [{ sheetIndex: 0, status: 'idle' }],
  scenes: [], selectedSceneId: '', linkDraft: { url: '', mode: 'automatic', style: 'remake' }, exportedFile: '',
};
const filled = {
  topic: 'Cây cảnh mini', targetAudience: 'Dân văn phòng', scriptHook: 'Bạn có biết?', scriptBody: 'Ý một\nÝ hai', scriptCta: 'Mua ngay',
  assets: [asset('a1', 'image'), asset('a2', 'image'), asset('logo', 'logo')], logoAssetId: 'logo',
};
const productScenes = Array.from({ length: 16 }, (_, i) => scene(i, { tileIndex: i, status: i < 8 ? 'ready' : 'idle', mediaFileName: i < 4 ? `tile-${i}.png` : undefined }));
const longScenes = Array.from({ length: 6 }, (_, i) => scene(i, { duration: 6, sceneImageFileName: i < 4 ? `img-${i}.png` : undefined, sceneImageUrl: i < 4 ? `/files/img-${i}.png` : undefined, sceneVideoFileName: i < 2 ? `vid-${i}.mp4` : undefined, sceneVideoUrl: i < 2 ? `/files/vid-${i}.mp4` : undefined }));
const readySheet = { sheetIndex: 0, status: 'ready', fileName: 'sheet0.png', url: '/files/sheet0.png', videoStatus: 'ready', videoFileName: 'sheet0.mp4', videoUrl: '/files/sheet0.mp4' };

const draft = (over: Record<string, unknown>) => ({ ...baseDraft, ...over });
const caps = { scriptAI: true, aiImage: true, videoAi: false, exportVideo: true };
const ai = (label: string) => ({ ready: true, provider: label, providerLabel: label, problem: '' });

const scenarios: Record<string, { draft: unknown; props?: Record<string, unknown> }> = {
  'product-1-empty': { draft: draft({}) },
  'product-1-filled': { draft: draft({ ...filled }), props: { capabilities: caps, scriptBrowserAi: ai('Gemini'), imageBrowserAi: ai('Muse') } },
  'product-1-report': { draft: draft({ ...filled, sourceMode: 'report', reportBrief: { topic: 'Cây cảnh', targetAudience: 'Dân văn phòng', painPoints: 'đau 1', contentAngle: 'góc 1', audienceOptions: ['Dân văn phòng'], painOptions: ['đau 1', 'đau 2'], angleOptions: ['góc 1', 'góc 2'] }, selectedPains: ['đau 1'], selectedAngles: ['góc 1'], painPoints: 'đau 1\nđau 2', contentAngle: 'góc 1' }) },
  'product-2': { draft: draft({ ...filled, step: 2, scenes: productScenes }), props: { capabilities: caps } },
  'product-3-idle': { draft: draft({ ...filled, step: 3, scenes: productScenes }), props: { capabilities: caps } },
  'product-3-ready': { draft: draft({ ...filled, step: 3, scenes: productScenes, storyboardSheets: [readySheet] }), props: { capabilities: caps } },
  'product-4': { draft: draft({ ...filled, step: 4, scenes: productScenes, storyboardSheets: [readySheet], exportedFile: 'out.mp4' }), props: { capabilities: caps } },
  'product-60s-3': { draft: draft({ ...filled, step: 3, productDuration: 60, scenes: productScenes, storyboardSheets: [{ sheetIndex: 0, status: 'idle' }] }), props: { capabilities: caps } },
  'product-4-exporting': { draft: draft({ ...filled, step: 4, scenes: productScenes, storyboardSheets: [readySheet] }), props: { capabilities: caps, watched: { id: 'job1', kind: 'export' }, finished: null, jobLog: 'Đang xuất…' } },
  'product-4-failed': { draft: draft({ ...filled, step: 4, scenes: productScenes, storyboardSheets: [readySheet] }), props: { capabilities: caps, watched: { id: 'job1', kind: 'export' }, finished: { status: 'error', logs: [], error: 'ffmpeg lỗi' }, jobMessage: { text: 'Xuất thất bại', error: true } } },
  'long-1': { draft: draft({ ...filled, createType: 'long' }) },
  'long-2': { draft: draft({ ...filled, createType: 'long', step: 2, scenes: longScenes }), props: { capabilities: caps } },
  'long-3': { draft: draft({ ...filled, createType: 'long', step: 3, scenes: longScenes }), props: { capabilities: { ...caps, videoAi: true } } },
  'long-4': { draft: draft({ ...filled, createType: 'long', step: 4, scenes: longScenes, exportedFile: 'long.mp4' }), props: { capabilities: caps } },
};

test('"Tạo video" renders every step exactly as the saved snapshot', async () => {
  const vite = await createServer({
    root: path.join(root, 'frontend'), configFile: path.join(root, 'frontend/vite.config.ts'), logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { CreateVideo } = await vite.ssrLoadModule('/src/features/video-studio/create-video.tsx');
    const noop = () => {};
    const html: Record<string, string> = {};
    for (const [name, { draft: d, props = {} }] of Object.entries(scenarios)) {
      try {
        html[name] = renderToStaticMarkup(createElement(CreateVideo, {
          draft: d, setDraft: noop, watched: null, finished: null, jobLog: '', jobMessage: { text: '' },
          onStartJob: noop, onJobError: noop, onOpenInEdit: noop, ...props,
        }));
      } catch (e) { throw new Error(`scenario "${name}": ${(e as Error).message}`); }
      assert.ok(html[name].length > 500, `${name} rendered almost nothing`);
    }
    if (process.env.UPDATE_SNAPSHOT || !existsSync(fixture)) { writeFileSync(fixture, JSON.stringify(html, null, 1) + '\n'); return; }
    const saved = JSON.parse(readFileSync(fixture, 'utf8'));
    assert.deepEqual(Object.keys(html), Object.keys(saved), 'scenario list changed');
    for (const name of Object.keys(html)) assert.equal(html[name], saved[name], `HTML of "${name}" changed`);
  } finally { await vite.close(); }
});

test('"Tạo video": các hành động chỉnh bản nháp chạy đúng qua hook điều khiển', async () => {
  const vite = await createServer({
    root: path.join(root, 'frontend'), configFile: path.join(root, 'frontend/vite.config.ts'), logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { useCreateVideo } = await vite.ssrLoadModule('/src/features/video-studio/create/use-create-video.ts');
    const start = { ...baseDraft, ...filled, scenes: [scene(0), scene(1), scene(2)] };
    let latest: any = start;
    let controller: any;
    const props = {
      // Giống useState của trang cha: nhận cả giá trị lẫn hàm cập nhật.
      draft: start, setDraft: (next: unknown) => { latest = typeof next === 'function' ? next(latest) : next; }, watched: null, finished: null, jobLog: '', jobMessage: { text: '' },
      onStartJob: () => {}, onJobError: () => {}, onOpenInEdit: () => {},
    };
    const Probe = () => { controller = useCreateVideo(props); return null; };
    renderToStaticMarkup(createElement(Probe));

    for (const name of ['moveScene', 'addScene', 'duplicateScene', 'deleteScene', 'switchFlowType', 'changeProductDuration', 'generateScript', 'generateStoryboard',
      'generateStoryboardSheet', 'generateSheetVideo', 'runPipeline', 'runLongFullPipeline', 'startExport', 'handleUploadFiles']) {
      assert.equal(typeof controller[name], 'function', name);
    }
    const ids = () => latest.scenes.map((s: { id: string }) => s.id);
    // Trang cha cập nhật trước khi component render lại (kết quả render, "Tạo video từ báo cáo"): không được bị ghi đè.
    latest = { ...latest, targetAudience: 'từ trang cha' };

    controller.moveScene('scene-0', 1);
    assert.deepEqual(ids(), ['scene-1', 'scene-0', 'scene-2']);
    controller.deleteScene('scene-1');
    assert.deepEqual(ids(), ['scene-0', 'scene-2']);
    controller.duplicateScene(start.scenes[2]);
    assert.equal(latest.scenes.length, 3);
    assert.equal(new Set(ids()).size, 3, 'bản sao phải có id mới');
    controller.switchFlowType('long');
    assert.equal(latest.createType, 'long');
    controller.changeProductDuration(60);
    assert.equal(latest.productDuration, 60);
    assert.equal(latest.targetAudience, 'từ trang cha');
    assert.equal(controller.isProduct, true);
    assert.equal(controller.imageAssets.length, 2);
    assert.equal(controller.pipeDoneCount, 2, 'xong bước nội dung (đã có hook/body/cta) và bước cảnh (đã có 3 cảnh)');
  } finally { await vite.close(); }
});
