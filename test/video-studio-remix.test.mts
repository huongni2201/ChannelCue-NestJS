import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;

test('Tải video tìm được: AI chỉ viết lời, app tự dựng', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'remix-'));
  const saved = { YTDLP_PATH: process.env.YTDLP_PATH, VIENEU_PYTHON: process.env.VIENEU_PYTHON };
  const clip = path.join(tmp, 'clip.mp4');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);

  // yt-dlp giả: ghi lại tham số, trả info.json, chép clip ra chỗ -o.
  const fake = path.join(tmp, 'yt-dlp.mjs');
  const calls = path.join(tmp, 'calls.jsonl');
  const infoFile = path.join(tmp, 'info.json');
  fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(a) + '\\n');
const info = JSON.parse(fs.readFileSync(${JSON.stringify(infoFile)}, 'utf8'));
if (info.error) { console.error('ERROR: ' + info.error); process.exit(1); }
if (info.hang) await new Promise((r) => setTimeout(r, 60000));
if (a.includes('--dump-single-json')) console.log(JSON.stringify(info));
else if (!info.tooBig) fs.copyFileSync(${JSON.stringify(clip)}, a[a.indexOf('-o') + 1].replace('%(ext)s', 'mp4'));
`);
  process.env.YTDLP_PATH = fake;
  // VieNeu giả: mỗi câu thành một đoạn tiếng 1 giây.
  const voice = path.join(tmp, 'env', 'Scripts', 'vieneu.mjs');
  const voicesFile = path.join(tmp, 'env', 'Lib', 'site-packages', 'vieneu', 'assets', 'voices_v3_turbo.json');
  const usedVoice = path.join(tmp, 'voice.txt');
  for (const file of [voice, voicesFile]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(voicesFile, JSON.stringify({ presets: { 'Trúc Ly': { description: 'Nữ · Bắc' }, 'Thục Đoan': { description: 'Nữ · Nam' }, 'x"); import os': {} } }));
  fs.writeFileSync(voice, `import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(usedVoice)}, process.argv[3]);
for (const line of JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))) execFileSync(${JSON.stringify(ffmpeg)}, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', line.out]);
`);
  process.env.VIENEU_PYTHON = voice;
  const ytCalls = () => fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : [];
  const now = Math.floor(Date.now() / 1000);
  const setInfo = (info: object) => { fs.rmSync(calls, { force: true }); fs.writeFileSync(infoFile, JSON.stringify({ duration: 4, timestamp: now - 3600, view_count: 1234, ...info })); };

  const plan = { hook: 'Mặc là xinh', scenes: [{ start: 0, end: 2, narration: 'Xin chào các bạn' }, { start: 2, end: 4.4, narration: 'Đặt ngay hôm nay' }] };
  let reply: string | null = '';
  let hasWatcher = true;
  let agyCalls = 0;
  let abortedWatch = false;
  const watched: { file: string; prompt: string }[] = [];
  const renders: { spec: any; media: { video?: string; audio?: string; width: number; height: number; seconds: number }[] }[] = [];
  const { startStudioApp, offBridge } = await import('./helpers/studio-app.mts');
  const { OUTPUT_DIR, PRODUCTS_DIR } = await import('../dist/backend/modules/video-studio/service.mjs');
  const { probe } = await import('../dist/backend/modules/video-studio/ai-edit.mjs');
  const { remixTools } = await import('../dist/backend/modules/video-studio/remix.mjs');
  const realRender = remixTools.render;
  remixTools.render = async (specFile: string, out: string) => {
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    assert.ok(spec.scenes.every((s: any) => fs.existsSync(s.mediaFile) && fs.existsSync(s.audioFile)));
    renders.push({ spec, media: await Promise.all(spec.scenes.map((s: any) => probe(s.mediaFile))) });
    fs.copyFileSync(clip, out);
  };
  const { base, close } = await startStudioApp({
    ...offBridge,
    canWatchVideo: () => hasWatcher,
    // reply null: Gemini chưa trả lời cho tới khi bị dừng.
    watchVideo: async (file: string, prompt: string, opts: { signal?: AbortSignal } = {}) => {
      watched.push({ file, prompt });
      if (reply !== null) return reply;
      await new Promise((done) => opts.signal?.addEventListener('abort', done, { once: true }));
      abortedWatch = true;
      throw new Error('đã đóng phiên');
    },
    // Video tải về không bao giờ được giao cho agy (agy được chạy lệnh).
    canEditVideo: () => true,
    editVideo: async () => { agyCalls++; },
  });
  const made: string[] = [];
  t.after(async () => {
    await close();
    remixTools.render = realRender;
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    for (const id of made) {
      fs.rmSync(path.join(OUTPUT_DIR, `${id}.mp4`), { force: true });
      fs.rmSync(path.join(PRODUCTS_DIR, id), { recursive: true, force: true });
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  const url = 'https://www.tiktok.com/@a/video/123';
  const post = (body: object, headers: Record<string, string> = own) => fetch(`${base}/remix`, { method: 'POST', headers, body: JSON.stringify(body) });
  const start = async (body: object = {}) => {
    const res = await post({ url, rights: true, frame: 3, ...body });
    const json = await res.json();
    assert.equal(res.status, 200, json.error);
    made.push(json.jobId);
    return json.jobId as string;
  };
  const job = async (id: string) => (await fetch(`${base}/jobs/${id}`, { headers: own })).json();
  const until = async (id: string, ok: (j: any) => boolean) => {
    // 60s: cắt và đọc thật mất ~11s trên máy 12 nhân, máy CI chậm hơn nhiều.
    for (let i = 0; i < 1200; i++) { const j = await job(id); if (ok(j)) return j; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('việc không tới trạng thái mong đợi');
  };
  const finish = (id: string) => until(id, (j) => !['pending', 'running'].includes(j.status));

  await t.test('từ chối yêu cầu sai trước khi chạy yt-dlp', async () => {
    setInfo({});
    assert.equal((await post({ url, rights: true }, { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' })).status, 403);
    for (const body of [{ url }, { url, rights: 'true' }, { url: 'http://127.0.0.1/video/1', rights: true }, { url: '--exec=calc', rights: true }, { url, rights: true, frame: 0 }, { url, rights: true, voice: 'Không Có' }, { url, rights: true, voice: 'x"); import os' }]) {
      assert.equal((await post(body)).status, 400, JSON.stringify(body));
    }
    hasWatcher = false;
    assert.match((await (await post({ url, rights: true })).json()).error, /Gemini/);
    hasWatcher = true;
    process.env.YTDLP_PATH = path.join(tmp, 'khong-co');
    assert.match((await (await post({ url, rights: true })).json()).error, /yt-dlp/);
    process.env.YTDLP_PATH = fake;
    process.env.VIENEU_PYTHON = path.join(tmp, 'khong-co');
    assert.match((await (await post({ url, rights: true })).json()).error, /VieNeu/);
    process.env.VIENEU_PYTHON = voice;
    assert.equal(ytCalls().length, 0);
  });

  await t.test('trang nhận danh sách giọng của VieNeu, bỏ tên có thể chen mã', async () => {
    const machine = async () => (await (await fetch(`${base}/machine`, { headers: own })).json()).capabilities;
    const { voices, defaultVoice } = await machine();
    assert.deepEqual(voices, [{ name: 'Trúc Ly', description: 'Nữ · Bắc' }, { name: 'Thục Đoan', description: 'Nữ · Nam' }]);
    assert.equal(defaultVoice, 'Trúc Ly');
    process.env.VIENEU_PYTHON = path.join(tmp, 'khong-co', 'Scripts', 'python.exe');
    assert.deepEqual((await machine()).voices, []);
    process.env.VIENEU_PYTHON = voice;
  });

  await t.test('AI viết lời, app cắt, đọc và dựng; giữ bản gốc', async () => {
    setInfo({});
    reply = 'Đây ạ:\n```json\n' + JSON.stringify(plan) + '\n```';
    const id = await start({ product: 'Váy đen', cta: 'Đặt ngay', voice: 'Thục Đoan' });
    const done = await finish(id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(fs.readFileSync(usedVoice, 'utf8'), 'Thục Đoan');
    assert.equal((await fetch(base + done.file, { headers: own })).status, 200);
    assert.ok(done.logs.some((l: string) => l.includes('1.234 lượt xem')), done.logs.join('\n'));
    for (const args of ytCalls()) {
      assert.deepEqual(args.slice(-2), ['--', url]);
      assert.ok(args.includes('default,-generic'));
    }
    assert.equal(agyCalls, 0);
    const { file, prompt } = watched.at(-1)!;
    assert.equal(file, path.join(PRODUCTS_DIR, id, 'source.mp4'));
    for (const part of [/Váy đen/, /Đặt ngay/, /dịch sang tiếng Việt/, /không đáng tin/, /JSON/]) assert.match(prompt, part);
    const { spec, media } = renders.at(-1)!;
    assert.deepEqual(
      [spec.format, spec.scale, spec.includeSubtitles, spec.voiceover, spec.keepClipAudio, spec.hookText],
      ['9:16', 1.5, true, false, false, 'Mặc là xinh'],
    );
    assert.deepEqual(spec.scenes.map((s: any) => [s.narration, s.mediaType, s.still]), [['Xin chào các bạn', 'video', true], ['Đặt ngay hôm nay', 'video', true]]);
    // Đoạn cắt: bỏ tiếng gốc, đúng khung, đúng độ dài (mốc 4,4 giây bị kéo về hết video).
    for (const m of media) {
      assert.deepEqual([m.audio, m.width, m.height], [undefined, 1080, 1920]);
      assert.ok(Math.abs(m.seconds - 2) < 0.2, String(m.seconds));
    }
    assert.deepEqual(fs.readdirSync(path.join(PRODUCTS_DIR, id)), ['source.mp4']);
  });

  await t.test('AI trả lời sai khuôn thì báo lỗi, không dựng', async () => {
    const scene = plan.scenes[0];
    const before = renders.length;
    for (const bad of [
      'tôi không xem được video',
      JSON.stringify({ scenes: [] }),
      JSON.stringify({ scenes: [{ ...scene, start: 10, end: 12 }] }),
      JSON.stringify({ scenes: [{ ...scene, narration: 'a'.repeat(401) }] }),
      JSON.stringify({ scenes: [{ ...scene, narration: '  ' }] }),
      JSON.stringify({ scenes: Array(31).fill(scene) }),
    ]) {
      setInfo({});
      reply = bad;
      const id = await start();
      const done = await finish(id);
      assert.equal(done.status, 'error', bad.slice(0, 80));
      assert.match(done.error, /Gemini/);
      assert.ok(!fs.existsSync(path.join(PRODUCTS_DIR, id)));
    }
    assert.equal(renders.length, before);
  });

  await t.test('Dừng lúc Gemini đang xem thì đóng phiên và dọn', async () => {
    setInfo({});
    reply = null;
    const before = watched.length;
    const id = await start();
    await until(id, () => watched.length > before);
    await fetch(`${base}/jobs/${id}/stop`, { method: 'POST', headers: own });
    reply = JSON.stringify(plan);
    // Việc sau chỉ chạy được khi việc bị dừng đã nhả hàng đợi.
    assert.equal((await finish(await start())).status, 'completed');
    assert.equal((await job(id)).status, 'stopped');
    assert.ok(abortedWatch);
    assert.ok(!fs.existsSync(path.join(PRODUCTS_DIR, id)));
  });

  await t.test('số liệu thật không đạt hoặc tải lỗi thì báo và dọn thư mục', async () => {
    const before = watched.length;
    const cases: [object, RegExp][] = [
      [{ timestamp: now - 10 * 86400 }, /10 ngày trước/],
      [{ timestamp: null, upload_date: '20200101' }, /ngày trước/],
      [{ duration: 600 }, /600s/],
      [{ is_live: true }, /trực tiếp/],
      [{ duration: null }, /thời lượng/],
      [{ timestamp: null }, /ngày đăng/],
      [{ error: 'Video unavailable' }, /Video unavailable/],
      [{ tooBig: true }, /lớn hơn/],
    ];
    for (const [info, reason] of cases) {
      setInfo(info);
      const id = await start();
      const done = await finish(id);
      assert.equal(done.status, 'error');
      assert.match(done.error, reason);
      assert.ok(!fs.existsSync(path.join(PRODUCTS_DIR, id)));
    }
    assert.equal(watched.length, before);
  });

  await t.test('đang chạy thì không nhận trùng link; Dừng giết yt-dlp', async () => {
    setInfo({ hang: true });
    const id = await start();
    await until(id, (j) => j.status === 'running' && ytCalls().length === 1);
    assert.equal((await post({ url, rights: true })).status, 409);
    await fetch(`${base}/jobs/${id}/stop`, { method: 'POST', headers: own });
    assert.equal((await job(id)).status, 'stopped');
    // Việc sau chỉ chạy được khi tiến trình cũ đã chết.
    setInfo({});
    assert.equal((await finish(await start())).status, 'completed');
    assert.equal((await job(id)).status, 'stopped');
  });
});
