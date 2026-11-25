import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { api } from '../apps/video-studio/dist/http.mjs';

test('Video Studio exposes direct tab URLs, capabilities, asset upload, and script/storyboard APIs', async (t) => {
  process.env.REVID_GOP = '1';
  const previousAdapter = api.defaults.adapter;
  const previousGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fake-gemini-key';

  const { server } = await import('../apps/video-studio/dist/server.mjs');
  const listener = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as any).port));
  });

  const projectId = '0123456789abcdef0123456789abcdef';
  const projectDir = path.resolve(import.meta.dirname, '..', 'apps/video-studio/products', projectId);

  t.after(async () => {
    api.defaults.adapter = previousAdapter;
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${listener}`;
  const ownHeaders = { 'sec-fetch-site': 'same-origin' };

  // 1. Direct tab URLs redirect to canonical ?tab=...
  for (const [route, expected] of [
    ['/research', '/?tab=research'],
    ['/create', '/?tab=create'],
    ['/edit', '/?tab=edit'],
    ['/tao-video', '/?tab=create'],
    ['/chinh-sua', '/?tab=edit'],
  ] as const) {
    const res = await fetch(base + route, { redirect: 'manual' });
    assert.equal(res.status, 302, route);
    assert.equal(res.headers.get('location'), expected, route);
  }

  // 2. /machine reports capabilities
  const machine = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(typeof machine.khaNang, 'object');
  assert.equal(machine.khaNang.aiKichBan, true);
  assert.equal(machine.khaNang.xuatVideo, true);

  // 3. Upload product image without needing external API key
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
  api.defaults.adapter = async (config) => {
    const body = JSON.parse(config.data);
    const sys = String(body.messages?.[0]?.content || '');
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

  // 7. Product video storyboard: 10/15s -> 1 sheet 3x3 (9 scenes), 30s -> 1 sheet 4x4 (16 scenes), 60s -> 2 sheets 4x4 (32 scenes)
  for (const [dur, expectedGrid, expectedSheets, expectedCount] of [[10, 3, 1, 9], [15, 3, 1, 9], [30, 4, 1, 16], [60, 4, 2, 32]] as const) {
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
    if (dur === 60) {
      assert.equal(prodSb.scenes[15].sheetIndex, 0);
      assert.equal(prodSb.scenes[16].sheetIndex, 1);
      assert.equal(prodSb.scenes[31].tileIndex, 15);
    }
  }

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

  const { extractJsonObject } = await import('../apps/video-studio/dist/service.mjs');
  const { parseResearchReply, setWebChatBridge } = await import('../apps/video-studio/dist/trend-research.mjs');
  t.after(() => setWebChatBridge(null));

  // Without Browser AI bridge, /machine reports anhAi = false, videoAi = false and ai-image / ai-video return 400
  const machineNoBridge = await (await fetch(`${base}/machine`, { headers: ownHeaders })).json();
  assert.equal(machineNoBridge.khaNang.anhAi, false);
  assert.equal(machineNoBridge.khaNang.videoAi, false);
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
  setWebChatBridge({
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
  assert.equal(machineWithBridge.khaNang.anhAi, true);
  assert.equal(machineWithBridge.khaNang.videoAi, true);
  assert.equal(machineWithBridge.aiAnhTrinhDuyet.ready, true);
  assert.equal(machineWithBridge.aiAnhTrinhDuyet.providerLabel, 'Gemini');
  assert.equal(machineWithBridge.aiVideoTrinhDuyet.ready, true);
  assert.equal(machineWithBridge.aiVideoTrinhDuyet.providerLabel, 'Muse (Meta)');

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
      scenes: Array.from({ length: 9 }, (_, i) => ({ id: `s3-${i}`, visualPrompt: `Shot 3x3 ${i + 1}` })),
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
      scenes: Array.from({ length: 9 }, (_, i) => ({ duration: 1.67, motionPrompt: `Pan ${i + 1}`, visualPrompt: `Frame ${i + 1}` })),
    }),
  });
  assert.equal(vid3Res.status, 200);
  const vid3Json = await vid3Res.json();
  assert.equal(vid3Json.gridSize, 3);
  assert.equal(vid3Json.provider, 'muse');
  assert.match(webMediaCalls.at(-1)?.prompt || '', /3x3 \(9 khung/);
  assert.match(webMediaCalls.at(-1)?.prompt || '', /Shot 9 \(.*row 3 col 3\)/);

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
  assert.equal(machineVideoOff.khaNang.anhAi, true);
  assert.equal(machineVideoOff.khaNang.videoAi, false);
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

  const researchCard = parseResearchReply('## Tóm tắt\nRất tốt.\n\nJSON\n{"videos":[{"link":"https://www.tiktok.com/@a/video/123","tieuDe":"Mẫu"}]}\nSử dụng mã một cách thận trọng.');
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
  assert.equal(webSb.gridSize, 3);
  assert.equal(webSb.scenes.length, 9);
  assert.equal(webSb.scenes[0].narration, 'Cuối tuần này lên đồ đi chơi sao cho');
  assert.equal(webSb.scenes[0].duration, 1.67);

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
