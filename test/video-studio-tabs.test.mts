import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { api } from '../dist/backend/modules/video-studio/http.mjs';
import { fakeVieneu } from './helpers/vieneu.mts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;

test('Video Studio exposes capabilities, asset upload, and script/storyboard APIs', async (t) => {
  const previousAdapter = api.defaults.adapter;
  const previousGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fake-gemini-key';
  fakeVieneu(process.env.VIDEO_STUDIO_DATA!);

  const { startStudioApp } = await import('./helpers/studio-app.mts');
  const { base, close } = await startStudioApp();

  const projectId = '0123456789abcdef0123456789abcdef';
  const projectDir = path.resolve(import.meta.dirname, '..', 'backend/modules/video-studio/products', projectId);

  t.after(async () => {
    api.defaults.adapter = previousAdapter;
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    await close();
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  const ownHeaders = { 'sec-fetch-site': 'same-origin' };

  // 1. /machine reports capabilities
  const machine = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(typeof machine.capabilities, 'object');
  assert.equal(machine.capabilities.scriptAI, true);
  assert.equal(machine.capabilities.exportVideo, true);

  // 2. Upload product image without needing external API key
  const pngBytes = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de', 'hex');
  const uploadRes = await fetch(`${base}/create/assets/${projectId}/san-pham.png`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'image/png' },
    body: pngBytes,
  });
  assert.equal(uploadRes.status, 200);
  const uploaded = await uploadRes.json();
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.kind, 'image');
  assert.match(uploaded.url, new RegExp(`^/create/assets/${projectId}/`));

  const assetRes = await fetch(base + uploaded.url, { headers: ownHeaders });
  assert.equal(assetRes.status, 200);
  assert.equal(assetRes.headers.get('content-type'), 'image/png');

  // 4. Script & Storyboard generation via mocked Gemini
  let lastSystem = '';
  api.defaults.adapter = async (config) => {
    const body = JSON.parse(config.data);
    const sys = String(body.messages?.[0]?.content || '');
    lastSystem = sys;
    if (sys.includes('storyboard')) {
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          choices: [{
            message: {
              content: JSON.stringify({
                scenes: [
                  { duration: 4, narration: 'Mở đầu về máy lọc nước', visualPrompt: 'Cận cảnh vòi nước', suggestedAsset: 'san-pham.png' },
                  { duration: 5, narration: 'Nhắn tin nhận báo giá ngay', visualPrompt: 'Ảnh sản phẩm hoàn chỉnh', suggestedAsset: '' },
                ],
              }),
            },
          }],
        },
      };
    }
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        choices: [{
          message: {
            content: JSON.stringify({
              hook: 'Nước máy nhà bạn có mùi clo?',
              body: 'Máy lọc âm tủ xử lý trong 3 giây.',
              cta: 'Nhắn tin ngay để nhận tư vấn.',
            }),
          },
        }],
      },
    };
  };

  const scriptRes = await fetch(`${base}/create/script`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ topic: 'Máy lọc nước', targetDuration: 30, format: '9:16', language: 'vi' }),
  });
  assert.equal(scriptRes.status, 200);
  const scriptJson = await scriptRes.json();
  assert.equal(scriptJson.hook, 'Nước máy nhà bạn có mùi clo?');

  const sbRes = await fetch(`${base}/create/storyboard`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      topic: 'Máy lọc nước',
      format: '9:16',
      targetDuration: 30,
      hook: scriptJson.hook,
      body: scriptJson.body,
      cta: scriptJson.cta,
      assets: [{ name: 'san-pham.png', kind: 'image' }],
    }),
  });
  assert.equal(sbRes.status, 200);
  const sbJson = await sbRes.json();
  assert.equal(sbJson.scenes.length, 2);
  assert.equal(sbJson.scenes[0].duration, 4);

  // 5. Scene media from non-local origin returns 403
  const mediaRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, source: 'ai-image', prompt: 'Clean kitchen', format: '9:16' }),
  });
  assert.equal(mediaRes.status, 403);

  // 6. Product video requires at least 1 sample product image
  const noRefScript = await fetch(`${base}/create/script`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ createType: 'product', projectId, topic: 'Bình giữ nhiệt', targetDuration: 30 }),
  });
  assert.equal(noRefScript.status, 400);

  const noRefSb = await fetch(`${base}/create/storyboard`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ createType: 'product', projectId, topic: 'Bình giữ nhiệt', targetDuration: 30, hook: 'Mở đầu' }),
  });
  assert.equal(noRefSb.status, 400);

  // 7. Product video storyboard: mỗi clip 7,5–10s là một bảng 2x2 (4 cảnh)
  for (const [dur, expectedGrid, expectedSheets, expectedCount] of [[10, 2, 1, 4], [15, 2, 2, 8], [30, 2, 4, 16], [60, 2, 8, 32]] as const) {
    const prodSbRes = await fetch(`${base}/create/storyboard`, {
      method: 'POST',
      headers: { ...ownHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        createType: 'product',
        projectId,
        referenceFileNames: [uploaded.fileName],
        topic: 'Bình giữ nhiệt inox',
        format: '9:16',
        targetDuration: dur,
        hook: 'Giữ nhiệt 12 giờ',
        body: 'Chất liệu inox 316 an toàn',
        cta: 'Đặt ngay hôm nay',
      }),
    });
    assert.equal(prodSbRes.status, 200, `product ${dur}s`);
    const prodSb = await prodSbRes.json();
    assert.equal(prodSb.gridSize, expectedGrid, `gridSize for ${dur}s`);
    assert.equal(prodSb.sheetCount, expectedSheets, `sheetCount for ${dur}s`);
    assert.equal(prodSb.expectedScenes, expectedCount, `expectedScenes for ${dur}s`);
    assert.equal(prodSb.scenes.length, expectedCount, `scenes.length for ${dur}s`);
    assert.equal(prodSb.scenes[0].sheetIndex, 0);
    assert.equal(prodSb.scenes[expectedGrid * expectedGrid - 1].tileIndex, expectedGrid * expectedGrid - 1);
    assert.equal(prodSb.scenes.at(-1).sheetIndex, expectedSheets - 1);
    for (let i = 0; i < expectedSheets; i++) {
      const sum = prodSb.scenes.slice(i * 4, (i + 1) * 4).reduce((n: number, sc: { duration: number }) => n + sc.duration, 0);
      assert.ok(Math.abs(sum - dur / expectedSheets) < 0.1, `clip ${i + 1} của ${dur}s dài ${sum}s`);
    }
  }

  // Luật dựng cảnh bán hàng phải có trong yêu cầu gửi AI viết storyboard
  assert.match(lastSystem, /Cảnh 1 là hook/);
  assert.match(lastSystem, /không ghép trước\/sau/);
  assert.match(lastSystem, /Không yêu cầu chữ/);
  assert.match(lastSystem, /Không dàn dựng thử nghiệm/);

  // 8. 4x4 Storyboard sheet generation via Browser AI Web + real ffmpeg slicing into 16 tiles + Long video 2-phase (ref->Browser AI image->5-10s video)
  // Create a valid 16x16 PNG using zlib so ffmpeg slices it cleanly into 16 4x4 tiles
  const zlib = await import('node:zlib');
  const makePng = (w: number, h: number) => {
    const crcTable = new Uint32Array(256).map((_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      return c >>> 0;
    });
    const crc32 = (buf: Buffer) => {
      let c = 0xffffffff;
      for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, 'ascii');
      const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
      return Buffer.concat([len, t, data, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.alloc((w * 3 + 1) * h);
    const idat = zlib.deflateSync(raw);
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', idat),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  };
  const valid16Png = makePng(16, 16);
  const fakeMp4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');

  const { extractJsonObject } = await import('../dist/backend/modules/video-studio/service.mjs');
  const { parseResearchReply, setWebChatBridge } = await import('../dist/backend/modules/video-studio/trend-research.mjs');
  t.after(() => setWebChatBridge(null));

  // Without Browser AI bridge, /machine reports anhAi = false, videoAi = false and ai-image / ai-video return 400
  const machineNoBridge = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machineNoBridge.capabilities.aiImage, false);
  assert.equal(machineNoBridge.capabilities.videoAi, false);
  const noBridgeImgRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, source: 'ai-image', prompt: 'Clean kitchen', format: '9:16' }),
  });
  assert.equal(noBridgeImgRes.status, 400);
  const noBridgeVidRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, source: 'ai-video', prompt: 'Clean kitchen', format: '16:9', duration: 6 }),
  });
  assert.equal(noBridgeVidRes.status, 400);

  // Wire mocked Browser AI Web bridge for image (Gemini) & video (Muse) generation independently (no RevidAPI key required)
  const webMediaCalls: { kind: string; prompt: string; files?: string[] }[] = [];
  let videoBridgeReady = true;
  let editor: ((inputs: string[], output: string, prompt: string, signal?: AbortSignal) => Promise<void>) | undefined;
  const editCalls: { inputs: string[]; prompt: string }[] = [];
  setWebChatBridge({
    canEditVideo: () => !!editor,
    editVideo: async (inputs, output, prompt, opts) => { editCalls.push({ inputs, prompt }); await editor!(inputs, output, prompt, opts?.signal); },
    status: () => ({ ready: true, provider: 'gemini', providerLabel: 'Gemini', accountLabel: '1 tài khoản', problem: '' }),
    mediaStatus: () => ({ ready: true, provider: 'gemini', providerLabel: 'Gemini', accountLabel: '1 tài khoản', problem: '' }),
    videoStatus: () => (videoBridgeReady
      ? { ready: true, provider: 'muse', providerLabel: 'Muse (Meta)', accountLabel: '1 tài khoản', problem: '' }
      : { ready: false, provider: '', providerLabel: '', accountLabel: '', problem: 'chưa chọn nhà cung cấp AI ở Cài đặt' }),
    ask: async () => ({ provider: 'gemini', text: '{}' }),
    makeMedia: async (kind, prompt, opts) => {
      webMediaCalls.push({ kind, prompt, files: opts?.files });
      if (kind === 'video') return { buf: fakeMp4, type: 'video/mp4', provider: 'muse' };
      return { buf: valid16Png, type: 'image/png', provider: 'gemini' };
    },
  });

  const machineWithBridge = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machineWithBridge.capabilities.aiImage, true);
  assert.equal(machineWithBridge.capabilities.videoAi, true);
  assert.equal(machineWithBridge.browserImageAI.ready, true);
  assert.equal(machineWithBridge.browserImageAI.providerLabel, 'Gemini');
  assert.equal(machineWithBridge.browserVideoAI.ready, true);
  assert.equal(machineWithBridge.browserVideoAI.providerLabel, 'Muse (Meta)');

  api.defaults.adapter = async (config) => {
    const url = String(config.url || '');
    if (url.includes('/chat/completions')) {
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          choices: [{
            message: {
              content: JSON.stringify({
                scenes: [
                  { duration: 3, narration: 'Cảnh 1 mở đầu câu chuyện', visualPrompt: 'Nhân vật chính bước vào văn phòng', motionPrompt: 'Slow dolly in', suggestedAssets: ['san-pham.png'] },
                  { duration: 15, narration: 'Cảnh 2 cao trào sản phẩm', visualPrompt: 'Nhân vật cầm sản phẩm mẫu', motionPrompt: 'Orbit camera slowly', suggestedAssets: ['san-pham.png'] },
                ],
              }),
            },
          }],
        },
      };
    }
    throw new Error(`Unexpected mocked URL: ${url}`);
  };

  // Generate 4x4 storyboard sheet (30s) via Browser AI Web & verify 16 sliced tiles exist
  const sheetRes = await fetch(`${base}/create/storyboard-sheet`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      sheetIndex: 0,
      gridSize: 4,
      targetDuration: 30,
      format: '9:16',
      topic: 'Bình giữ nhiệt inox',
      referenceFileNames: [uploaded.fileName],
      scenes: Array.from({ length: 16 }, (_, i) => ({ id: `s${i}`, visualPrompt: `Shot ${i + 1}` })),
    }),
  });
  assert.equal(sheetRes.status, 200);
  const sheetJson = await sheetRes.json();
  assert.equal(sheetJson.ok, true);
  assert.equal(sheetJson.gridSize, 4);
  assert.equal(sheetJson.provider, 'gemini');
  assert.equal(sheetJson.tiles.length, 16);
  assert.equal(webMediaCalls.length, 1);
  assert.equal(webMediaCalls[0].kind, 'image');
  assert.match(webMediaCalls[0].prompt, /4x4/);
  assert.equal(webMediaCalls[0].files?.length, 1);
  assert.ok(webMediaCalls[0].files?.[0].endsWith(uploaded.fileName));
  assert.equal((await fetch(base + sheetJson.tiles[0].url, { headers: ownHeaders })).status, 200);
  assert.equal((await fetch(base + sheetJson.tiles[15].url, { headers: ownHeaders })).status, 200);

  const longFrame = `${'A very detailed frame description. '.repeat(11)}END-OF-FRAME`;
  // Generate 3x3 storyboard sheet (15s) & video via Browser AI Web -> 9 sliced tiles & 3x3 video prompt
  const sheet3Res = await fetch(`${base}/create/storyboard-sheet`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      sheetIndex: 0,
      gridSize: 3,
      targetDuration: 15,
      format: '9:16',
      topic: 'Bình giữ nhiệt inox',
      referenceFileNames: [uploaded.fileName],
      scenes: Array.from({ length: 9 }, (_, i) => ({ id: `s3-${i}`, visualPrompt: i ? `Shot 3x3 ${i + 1}` : longFrame })),
    }),
  });
  assert.equal(sheet3Res.status, 200);
  const sheet3Json = await sheet3Res.json();
  assert.equal(sheet3Json.ok, true);
  assert.equal(sheet3Json.gridSize, 3);
  assert.equal(sheet3Json.tiles.length, 9);
  assert.equal(sheet3Json.tiles[8].row, 2);
  assert.equal(sheet3Json.tiles[8].col, 2);
  assert.match(webMediaCalls.at(-1)?.prompt || '', /3x3/);
  assert.match(webMediaCalls.at(-1)?.prompt || '', /Row 3 Col 3/);
  assert.doesNotMatch(webMediaCalls.at(-1)?.prompt || '', /Row 4/);
  assert.ok(webMediaCalls.at(-1)?.prompt.includes(longFrame), 'mô tả ô không bị cắt giữa câu');

  const slice3Res = await fetch(`${base}/create/storyboard-slice`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, sheetIndex: 0, gridSize: 3, fileName: sheet3Json.sheetFileName }),
  });
  assert.equal(slice3Res.status, 200);
  const slice3Json = await slice3Res.json();
  assert.equal(slice3Json.gridSize, 3);
  assert.equal(slice3Json.tiles.length, 9);

  const vid3Res = await fetch(`${base}/create/storyboard-video`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      sheetIndex: 0,
      gridSize: 3,
      targetDuration: 15,
      format: '9:16',
      topic: 'Bình giữ nhiệt inox',
      sheetFileName: sheet3Json.sheetFileName,
      // Cảnh 2 không có chuyển động: phải dùng trọn mô tả khung thay thế.
      scenes: Array.from({ length: 9 }, (_, i) => ({ duration: 1.67, motionPrompt: i === 1 ? '' : `Pan ${i + 1}`, visualPrompt: i < 2 ? longFrame : `Frame ${i + 1}` })),
    }),
  });
  assert.equal(vid3Res.status, 200);
  const vid3Json = await vid3Res.json();
  const preview = await (await fetch(`${base}/create/prompt-preview`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      kind: 'sheet', projectId, gridSize: 3, targetDuration: 15, format: '9:16', topic: 'Bình giữ nhiệt inox',
      scenes: Array.from({ length: 9 }, (_, i) => ({ duration: 1.67, motionPrompt: i === 1 ? '' : `Pan ${i + 1}`, visualPrompt: i < 2 ? longFrame : `Frame ${i + 1}` })),
    }),
  })).json();
  assert.equal(preview.prompt, webMediaCalls.at(-1)?.prompt, 'prompt copy đúng prompt đã gửi');
  assert.equal(vid3Json.gridSize, 3);
  assert.equal(vid3Json.provider, 'muse');
  assert.match(webMediaCalls.at(-1)?.prompt || '', /3x3 \(9 khung/);
  assert.match(webMediaCalls.at(-1)?.prompt || '', /Shot 9 \(.*row 3 col 3\)/);
  const videoPrompt = webMediaCalls.at(-1)?.prompt || '';
  assert.match(videoPrompt, /Shot 1 \([^\n]*\): Pan 1\n/, 'đã có ảnh lưới thì không tả lại khung');
  assert.ok(videoPrompt.includes(`: ${longFrame}\n`), 'mô tả thay thế không bị cắt');
  assert.match(videoPrompt, /Shot 1 is the hook/);
  assert.match(videoPrompt, /same face, hair/);
  assert.match(videoPrompt, /no voice-over/i);
  assert.match(videoPrompt, /No on-screen text/);
  assert.match(videoPrompt, /Avoid: /);

  // Bước 5: giao các clip rời cho Antigravity ghép và dựng một lần, clip gốc giữ nguyên.
  const run = promisify((await import('node:child_process')).execFile);
  const { PRODUCTS_DIR, OUTPUT_DIR } = await import('../dist/backend/modules/video-studio/service.mjs');
  const storedDir = path.join(PRODUCTS_DIR, projectId);
  // Video giả: `picture` và `sound` là nguồn lavfi. Chạy bất đồng bộ: chặn máy chủ cùng tiến trình quá 5 giây thì kết nối giữ sẵn bị đứt.
  const clip = async (name: string, picture: string, sound: string) => {
    const file = path.join(storedDir, `gia-lap-${name}.mp4`);
    await run(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', picture, '-f', 'lavfi', '-i', sound, '-t', '4', '-c:v', 'libx264', '-c:a', 'aac', '-pix_fmt', 'yuv420p', file]);
    return file;
  };
  const finished = await clip('dat', 'testsrc2=s=720x1280:d=4', 'sine=frequency=440:duration=4');
  const jobDone = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const job = await (await fetch(`${base}/jobs/${id}`, { headers: ownHeaders })).json();
      if (job.status !== 'running' && job.status !== 'pending') return job;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('việc dựng không kết thúc');
  };
  const parts: string[] = [];
  for (const n of [1, 2]) parts.push(path.basename(await clip(`clip-${n}`, 'testsrc2=s=720x1280:d=4', 'sine=frequency=440:duration=4')));
  const finalEdit = (topic: string, extra: Record<string, unknown> = {}) => fetch(`${base}/create/final-edit`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, format: '9:16', topic, videoFileNames: parts, scenes: Array.from({ length: 8 }, (_, i) => ({ duration: 1, motionPrompt: `Spin ${i + 1}`, narration: `Lời duyệt số ${i + 1}` })), ...extra }),
  });
  const redo = async (topic: string, extra: Record<string, unknown> = {}) => (await finalEdit(topic, extra)).json();
  const paidCalls = webMediaCalls.length;

  editor = async (_input, output) => { fs.copyFileSync(finished, output); };
  const edited = await redo('Váy đen', {
    brief: { language: 'en', audience: 'Dân văn phòng', painPoints: 'Ngại phối đồ', angle: 'Mặc nhanh', hook: 'Sáng nay mặc gì', body: 'Một chiếc là xong', cta: 'Đặt ngay hôm nay', includeSubtitles: false },
  });
  assert.match(edited.editJobId, /^[0-9a-f]{32}$/);
  const done = await jobDone(edited.editJobId);
  assert.equal(done.status, 'completed', done.error);
  assert.equal(done.file, `/files/${edited.editJobId}.mp4`);
  assert.equal((await fetch(base + done.file, { headers: ownHeaders })).status, 200);
  for (const file of parts) assert.ok(fs.existsSync(path.join(storedDir, file)), 'clip gốc vẫn còn');
  // Bản dựng nằm trong dự án để trang phát được.
  assert.match(edited.editFileName, /^final-[0-9a-f]{8}\.mp4$/);
  assert.equal((await fetch(`${base}/create/assets/${projectId}/${edited.editFileName}`, { headers: ownHeaders })).status, 200);
  const call = editCalls[0];
  assert.deepEqual(call.inputs.map((file) => path.basename(file)), parts, 'đủ clip, đúng thứ tự');
  assert.equal(webMediaCalls.length, paidCalls, 'không gọi lại AI video');
  assert.match(call.prompt, /VieNeu/);
  assert.match(call.prompt, /"--model","q8","--voice","Trúc Ly","--file","loi.txt"/, 'không chọn thì dùng giọng mặc định');
  assert.doesNotMatch(call.prompt, /from vieneu|HF_HOME/);
  assert.equal((await finalEdit('Váy đen', { brief: { voice: 'Không Có' } })).status, 400, 'giọng lạ');
  assert.match(call.prompt, /cắt cảnh ghép so sánh/i);
  assert.match(call.prompt, /không khoe.*khóa kéo, túi.*chất liệu/i);
  assert.match(call.prompt, /Váy đen/);
  assert.match(call.prompt, /clip-2\.mp4: Spin 5/, 'biết từng clip quay gì');
  assert.match(call.prompt, /output\.mp4/);
  for (const part of ['Lời duyệt số 1', 'Lời duyệt số 8', 'Dân văn phòng', 'Ngại phối đồ', 'Mặc nhanh', 'Sáng nay mặc gì', 'Một chiếc là xong', 'Đặt ngay hôm nay']) {
    assert.ok(call.prompt.includes(part), part);
  }
  assert.match(call.prompt, /tiếng Anh/);
  assert.match(call.prompt, /Không chèn phụ đề/);

  // Dựng lại: mỗi lượt một tệp riêng.
  const again = await redo('Váy đen');
  assert.equal((await jobDone(again.editJobId)).status, 'completed');
  assert.notEqual(again.editFileName, edited.editFileName);
  for (const file of [edited.editFileName, again.editFileName]) assert.ok(fs.existsSync(path.join(storedDir, file)), file);
  for (const videoFileNames of [undefined, [], [parts[0]], [parts[0], 'khong-co.mp4'], [parts[0], sheet3Json.sheetFileName]]) {
    assert.equal((await finalEdit('Váy đen', { videoFileNames })).status, 400, JSON.stringify(videoFileNames));
  }
  assert.equal((await finalEdit('Váy đen', { scenes: [] })).status, 400);
  assert.equal((await (await fetch(`${base}/machine`, { headers: ownHeaders })).json()).capabilities.videoEdit, true);
  const readyEditor = editor;
  editor = undefined;
  assert.equal((await finalEdit('Váy đen')).status, 400, 'máy chưa có Antigravity');
  editor = readyEditor;
  fs.rmSync(path.join(OUTPUT_DIR, `${again.editJobId}.mp4`), { force: true });

  // Chọn 720p/1080p: prompt ghi đúng cỡ khung, bản dựng khác cỡ bị loại.
  editor = async (input, output, prompt) => { await readyEditor!(input, output, prompt); };
  const sized = await redo('Váy đen', { resolution: 720 });
  assert.equal((await jobDone(sized.editJobId)).status, 'completed');
  assert.match(editCalls.at(-1)!.prompt, /xuất đúng 720×1280/);
  const wrong = await jobDone((await redo('Váy đen', { resolution: 1080 })).editJobId);
  assert.match(wrong.error, /cần 1080×1920/);

  // Nhắc tên thì agy không mở skill: prompt phải đưa đường dẫn những tệp đang có.
  const gemini = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'gemini-'));
  const skill = path.join(gemini, 'config', 'skills', 'story-and-shots', 'SKILL.md');
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(skill, 'x');
  const { buildEditPrompt } = await import('../dist/backend/modules/video-studio/ai-edit.mjs');
  const withSkills = buildEditPrompt({ clips: ['b'], seconds: 10, topic: 't', format: '9:16', language: 'vi', includeSubtitles: true, script: {} }, gemini);
  assert.match(withSkills, /đọc hết các tệp skill/i);
  assert.ok(withSkills.includes(skill));
  assert.ok(!withSkills.includes(path.join(gemini, 'config', 'skills', 'cinematic-direction')), 'tệp không có thì không nhắc');
  fs.rmSync(gemini, { recursive: true, force: true });

  // Bản dựng hỏng không được vào thư viện.
  const bad: [string, string, RegExp][] = [
    [await clip('den', 'color=c=black:s=720x1280:d=4', 'sine=frequency=440:duration=4'), 'Đen', /hình đen/],
    [await clip('cam', 'testsrc2=s=720x1280:d=4', 'anullsrc'), 'Câm', /im lặng/],
    [await clip('ngang', 'testsrc2=s=1280x720:d=4', 'sine=frequency=440:duration=4'), 'Ngang', /tỉ lệ/],
    [await clip('nho', 'testsrc2=s=90x160:d=4', 'sine=frequency=440:duration=4'), 'Nhỏ', /độ phân giải/],
  ];
  for (const [file, topic, reason] of bad) {
    editor = async (_input, output) => { fs.copyFileSync(file, output); };
    const made = await redo(topic);
    const job = await jobDone(made.editJobId);
    assert.equal(job.status, 'error', topic);
    assert.match(job.error, reason);
    assert.ok(!fs.existsSync(path.join(storedDir, made.editFileName)), topic);
    assert.equal((await fetch(`${base}/files/${made.editJobId}.mp4`, { headers: ownHeaders })).status, 404);
  }
  editor = async (_input, output) => { fs.writeFileSync(output, 'khong phai video'); };
  assert.equal((await jobDone((await redo('Lỗi')).editJobId)).status, 'error');

  // Bấm dừng: trình dựng bị huỷ và lỗi đến muộn không đổi trạng thái.
  let aborted = false;
  editor = (_input, _output, _prompt, signal) => new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => { aborted = true; reject(new Error('bị dừng')); });
  });
  const stopping = await redo('Dừng');
  for (let i = 0; i < 100 && !editCalls.at(-1)?.prompt.includes('"Dừng"'); i++) await new Promise((r) => setTimeout(r, 50));
  await fetch(`${base}/jobs/${stopping.editJobId}/stop`, { method: 'POST', headers: ownHeaders });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(aborted, true, 'tiến trình dựng phải được báo dừng');
  assert.equal((await jobDone(stopping.editJobId)).status, 'stopped');
  editor = undefined;
  fs.rmSync(path.join(OUTPUT_DIR, `${edited.editJobId}.mp4`), { force: true });

  // Long video storyboard clamps every scene duration to 5..10s
  const longSbRes = await fetch(`${base}/create/storyboard`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      createType: 'long',
      projectId,
      topic: 'Hành trình 1 ngày',
      format: '16:9',
      targetDuration: 90,
      sceneDuration: 6,
      hook: 'Mở đầu',
      body: 'Nội dung dài',
      cta: 'Kết thúc',
      assets: [{ name: 'san-pham.png', kind: 'image' }],
    }),
  });
  assert.equal(longSbRes.status, 200);
  const longSb = await longSbRes.json();
  assert.equal(longSb.scenes.length, 2);
  assert.equal(longSb.scenes[0].duration, 5); // clamped up from 3 -> 5
  assert.equal(longSb.scenes[1].duration, 10); // clamped down from 15 -> 10
  assert.equal(longSb.scenes[0].motionPrompt, 'Slow dolly in');

  // Long video Phase 1: create scene image via Browser AI Web using reference image (no RevidAPI key)
  const longImgRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      source: 'ai-image',
      prompt: longSb.scenes[0].visualPrompt,
      format: '16:9',
      referenceFileNames: [uploaded.fileName],
    }),
  });
  assert.equal(longImgRes.status, 200);
  const longImg = await longImgRes.json();
  assert.equal(longImg.kind, 'image');
  assert.equal(longImg.provider, 'gemini');
  assert.equal(webMediaCalls.at(-1)?.files?.length, 1);

  // Long video Phase 2: create 5-10s video clip via Browser AI Web from the generated scene image (no RevidAPI key)
  const longVidRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      source: 'ai-video',
      prompt: longSb.scenes[0].visualPrompt,
      motionPrompt: longSb.scenes[0].motionPrompt,
      imageFileName: longImg.fileName,
      duration: 6,
      format: '16:9',
    }),
  });
  assert.equal(longVidRes.status, 200);
  const longVid = await longVidRes.json();
  assert.equal(longVid.kind, 'video');
  assert.equal(longVid.provider, 'muse');
  assert.equal(longVid.duration, 6);
  assert.equal(webMediaCalls.at(-1)?.kind, 'video');
  assert.equal(webMediaCalls.at(-1)?.files?.length, 1);
  assert.ok(webMediaCalls.at(-1)?.files?.[0].endsWith(longImg.fileName));
  assert.equal((await fetch(base + longVid.url, { headers: ownHeaders })).status, 200);

  // Disabling Video Browser AI in settings disables videoAi independently from image AI
  videoBridgeReady = false;
  const machineVideoOff = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machineVideoOff.capabilities.aiImage, true);
  assert.equal(machineVideoOff.capabilities.videoAi, false);
  const videoOffRes = await fetch(`${base}/create/scene-media`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, source: 'ai-video', prompt: 'Test', format: '16:9', duration: 6 }),
  });
  assert.equal(videoOffRes.status, 400);
  videoBridgeReady = true;

  // 9. Gemini Web JSON card extraction (JSON header + code block + disclaimer + trailing comma + webChatBridge fallback)

  const geminiCardRaw = [
    'JSON',
    '{',
    '  "scenes": [',
    '    {',
    '      "duration": 0.94,',
    '      "narration": "Cuối tuần này lên đồ đi chơi sao cho",',
    '      "onScreenText": "Lên đồ cuối tuần?",',
    '      "visualPrompt": "Vertical 9:16 lifestyle fashion shot {studio}, young Vietnamese woman",',
    '    },',
    '  ]',
    '}',
    'Sử dụng mã một cách thận trọng.',
  ].join('\n');
  const parsedCard = extractJsonObject(geminiCardRaw);
  assert.equal(parsedCard.scenes.length, 1);
  assert.equal(parsedCard.scenes[0].duration, 0.94);
  assert.equal(parsedCard.scenes[0].onScreenText, 'Lên đồ cuối tuần?');

  const proseWithBracesAndFence = 'Gợi ý theo khung {hook, body}:\n```json\n{"scenes":[{"duration":0.94,"narration":"ok"}]}\n```\nLưu ý {nhỏ}.';
  assert.equal(extractJsonObject(proseWithBracesAndFence).scenes[0].narration, 'ok');

  const bareArray = extractJsonObject('JSON\n[{"duration":0.94,"narration":"cảnh 1"}]');
  assert.equal(bareArray.scenes.length, 1);

  const researchCard = parseResearchReply('## Tóm tắt\nRất tốt.\n\nJSON\n{"videos":[{"link":"https://www.tiktok.com/@a/video/123","title":"Mẫu"}]}\nSử dụng mã một cách thận trọng.');
  assert.equal(researchCard.videos.length, 1);
  assert.equal(researchCard.reportMarkdown, '## Tóm tắt\nRất tốt.');

  // End-to-end /create/storyboard via Gemini Web bridge (no API keys)
  delete process.env.GEMINI_API_KEY;
  const storyboardPrompts: string[] = [];
  setWebChatBridge({
    status: () => ({ ready: true, provider: 'gemini', providerLabel: 'Gemini', accountLabel: 'Test', problem: '' }),
    ask: async (prompt) => {
      storyboardPrompts.push(prompt);
      return { provider: 'gemini', text: geminiCardRaw };
    },
  });
  t.after(() => setWebChatBridge(null));
  const webSbRes = await fetch(`${base}/create/storyboard`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      createType: 'product',
      projectId,
      referenceFileNames: [uploaded.fileName],
      topic: 'Váy đi chơi cuối tuần',
      format: '9:16',
      targetDuration: 15,
      hook: 'Cuối tuần này lên đồ đi chơi sao cho',
    }),
  });
  assert.equal(webSbRes.status, 200);
  const webSb = await webSbRes.json();
  assert.equal(webSb.gridSize, 2);
  assert.equal(webSb.scenes.length, 8);
  assert.equal(webSb.scenes[0].narration, 'Cuối tuần này lên đồ đi chơi sao cho');
  // Thời lượng theo ý AI (cảnh AI nêu ngắn hơn thì ngắn hơn), tổng vẫn đúng 15s.
  assert.ok(webSb.scenes[0].duration < webSb.scenes[3].duration);
  assert.ok(Math.abs(webSb.scenes.reduce((sum: number, sc: { duration: number }) => sum + sc.duration, 0) - 15) < 0.1);

  // Storyboard accepts mapped research fields directly (when Step 1 "Lên content" is skipped)
  const reportSbRes = await fetch(`${base}/create/storyboard`, {
    method: 'POST',
    headers: { ...ownHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      createType: 'product',
      projectId,
      referenceFileNames: [uploaded.fileName],
      topic: 'Váy đi chơi cuối tuần',
      targetAudience: 'Nữ văn phòng 24-32 tuổi',
      painPoints: 'Vải dễ nhăn khi ngồi lâu',
      contentAngle: 'Quay cận chất vải chống nhăn và thử phối 3 kiểu',
      format: '9:16',
      targetDuration: 15,
    }),
  });
  assert.equal(reportSbRes.status, 200);
  assert.match(storyboardPrompts.at(-1) || '', /Nữ văn phòng 24-32 tuổi/);
  assert.match(storyboardPrompts.at(-1) || '', /Vải dễ nhăn khi ngồi lâu/);
  assert.match(storyboardPrompts.at(-1) || '', /Quay cận chất vải chống nhăn/);
});
