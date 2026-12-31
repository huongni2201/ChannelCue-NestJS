// Tab Giọng đọc với VieNeu giả và ffmpeg thật.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fakeVieneu } from './helpers/vieneu.mts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;

test('Giọng đọc: nghe thử, clone, khôi phục, xoá', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-'));
  const saved = { VIENEU_RUST: process.env.VIENEU_RUST, VIENEU_HOME: process.env.VIENEU_HOME, VIENEU_VOICE: process.env.VIENEU_VOICE, VIDEO_STUDIO_DATA: process.env.VIDEO_STUDIO_DATA };
  // Chạy lẻ không nạp helpers/env.mts vẫn không đụng giọng thật: cuối test xoá cả thư mục giọng.
  process.env.VIDEO_STUDIO_DATA = path.join(tmp, 'studio');
  const { bin, presets: voicesFile, weights } = fakeVieneu(tmp);
  const calls = path.join(tmp, 'calls.jsonl');
  const slowFlag = path.join(tmp, 'slow');
  const badClone = path.join(tmp, 'bad-clone');
  const builtin = { meta: { note: 'gốc' }, default_voice: 'Trúc Ly', presets: { 'Trúc Ly': { description: 'Nữ · Bắc · Phong cách tự nhiên', speaker_emb: [0.5], codes: [[1]] }, 'Thái Sơn': { description: 'Nam · Nam · Phong cách kể chuyện', speaker_emb: [0.25], codes: [[2]] } } };
  fs.writeFileSync(voicesFile, JSON.stringify(builtin));
  fs.writeFileSync(bin, `import fs from 'node:fs';
const [command, ...args] = process.argv.slice(2);
const option = flag => args[args.indexOf(flag)+1];
if (option('--model') !== 'q8' || !args.includes('--cpu') || !fs.existsSync(option('--home'))) process.exit(1);
const name = args.includes('--voice-file') ? JSON.parse(fs.readFileSync(option('--voice-file'))).name : option('--voice');
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify([command, name]) + '\\n');
if (command === 'clone') {
  if (!fs.existsSync(option('--ref'))) process.exit(1);
  const profile = {name:option('--name'), speaker_emb:Array(192).fill(0.1), codes:[Array(16).fill(3)]};
  fs.writeFileSync(option('--save-voice'), fs.existsSync(${JSON.stringify(badClone)}) ? '{}' : JSON.stringify(profile));
} else if (name === 'Thái Sơn' && fs.existsSync(${JSON.stringify(slowFlag)})) setTimeout(() => {}, 20_000);
else fs.writeFileSync(option('--out'), 'RIFF ' + name + ': ' + fs.readFileSync(option('--file'), 'utf8'));
`);
  delete process.env.VIENEU_VOICE;
  const count = (kind: string) => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : []).filter((l) => JSON.parse(l)[0] === kind).length;
  const recording = (name: string, filter: string) => {
    const file = path.join(tmp, name);
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', filter, file]);
    return fs.readFileSync(file);
  };
  const long = recording('long.mp3', 'sine=duration=12');

  const { startStudioApp } = await import('./helpers/studio-app.mts');
  const { DATA_ROOT, jobs } = await import('../dist/backend/modules/video-studio/service.mjs');
  const voicesDir = path.join(DATA_ROOT, 'voices');
  const { base, close } = await startStudioApp();
  t.after(async () => {
    await close();
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    fs.rmSync(voicesDir, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const own = { 'sec-fetch-site': 'same-origin' };
  const send = async (method: string, url: string, body?: BodyInit, headers: Record<string, string> = own) => {
    const res = await fetch(`${base}/${url}`, { method, headers, body });
    return { status: res.status, ...(await res.json()) };
  };
  const post = (url: string, body: object) => send('POST', url, JSON.stringify(body));
  const library = () => send('GET', 'voices');
  const clone = (query: Record<string, string>, body: Buffer = long) =>
    send('POST', `voices/clone?${new URLSearchParams({ name: 'Chị Hoa', gender: 'Nữ', region: 'Bắc', rights: '1', ...query })}`, new Uint8Array(body));
  const recordings = () => fs.existsSync(voicesDir) ? fs.readdirSync(voicesDir).filter((f) => f.endsWith('.wav')) : [];

  await t.test('trang khác không gọi được', async () => {
    const other = { 'sec-fetch-site': 'cross-site' };
    for (const [method, url] of [['GET', 'voices'], ['POST', 'voices/preview'], ['POST', 'voices/clone'], ['POST', 'voices/default'], ['POST', 'voices/restore'], ['DELETE', 'voices/x']]) {
      assert.equal((await send(method, url, undefined, other)).status, 403, url);
    }
  });

  await t.test('nghe thử: câu mẫu theo phong cách, tạo một lần rồi dùng lại', async () => {
    const first = await post('voices/preview', { voice: 'Thái Sơn' });
    assert.equal(first.status, 200, first.error);
    const audio = await fetch(base + first.url);
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
    assert.match(await audio.text(), /^RIFF Thái Sơn: Bạn biết không/);
    assert.equal((await post('voices/preview', { voice: 'Thái Sơn' })).url, first.url);
    assert.equal(count('speak'), 1);
    assert.equal((await post('voices/preview', { voice: 'Không có' })).status, 400);
    assert.equal((await fetch(`${base}/voices/preview/..%2f..%2fsaved.json`)).status, 404);
  });

  await t.test('nghe thử giọng khác thì bỏ các lượt trước, không bắt chờ', async () => {
    fs.rmSync(path.join(DATA_ROOT, 'public', 'voice-preview'), { recursive: true, force: true });
    const before = count('speak');
    fs.writeFileSync(slowFlag, '');
    const slow = post('voices/preview', { voice: 'Thái Sơn' });
    while (count('speak') === before) await new Promise((r) => setTimeout(r, 20));
    const waiting = post('voices/preview', { voice: 'Thái Sơn' });
    await new Promise((r) => setTimeout(r, 50));
    const last = await post('voices/preview', { voice: 'Trúc Ly' });
    fs.rmSync(slowFlag);
    assert.equal(last.status, 200, last.error);
    assert.deepEqual([(await slow).status, (await waiting).status], [409, 409]);
    assert.ok(count('speak') <= before + 3);
  });

  await t.test('mở danh sách thì tạo sẵn câu mẫu cho mọi giọng', async () => {
    const before = count('speak');
    await library();
    while (count('speak') === before) await new Promise((r) => setTimeout(r, 20));
    const { warmSamples } = await import('../dist/backend/modules/video-studio/voices.mjs');
    await warmSamples();
    assert.equal(count('speak'), before + 1, 'chỉ giọng chưa có mới được tạo');
  });

  await t.test('tệp ghi âm quá 30MB: lần nào cũng nói rõ lý do', async () => {
    const big = Buffer.alloc(31 * 1024 * 1024);
    for (let i = 0; i < 6; i++) assert.match((await clone({}, big)).error, /quá 30MB/);
  });

  await t.test('clone sai thì từ chối, không để lại gì', async () => {
    const before = fs.readFileSync(voicesFile, 'utf8');
    assert.match((await clone({ rights: '' })).error, /quyền/);
    for (const name of ['', '__proto__', 'x"); import os', 'a'.repeat(41)]) assert.equal((await clone({ name })).status, 400, name);
    assert.equal((await clone({ region: 'Mỹ' })).status, 400);
    assert.equal((await clone({ name: 'trúc ly' })).status, 409);
    assert.match((await clone({}, Buffer.from('không phải âm thanh'))).error, /Không đọc được âm thanh/);
    assert.match((await clone({}, recording('short.wav', 'sine=duration=1'))).error, /ít nhất 3 giây/);
    assert.match((await clone({}, recording('silent.wav', 'anullsrc=d=6'))).error, /ít nhất 3 giây/);
    assert.equal(count('clone'), 0);
    fs.writeFileSync(badClone, '');
    assert.equal((await clone({})).status, 500);
    fs.rmSync(badClone);
    assert.equal(fs.readFileSync(voicesFile, 'utf8'), before);
    assert.deepEqual(recordings(), []);
  });

  await t.test('clone xong thì chọn được, giữ nguyên giọng có sẵn', async () => {
    const made = await clone({});
    assert.equal(made.status, 200, made.error);
    assert.deepEqual(JSON.parse(fs.readFileSync(voicesFile, 'utf8')), builtin);
    const profiles = path.join(voicesDir, 'profiles');
    const added = JSON.parse(fs.readFileSync(path.join(profiles, fs.readdirSync(profiles)[0]), 'utf8'));
    assert.equal(added.name, 'Chị Hoa');
    assert.equal(added.speaker_emb.length, 192);
    assert.deepEqual((await library()).voices.at(-1), { name: 'Chị Hoa', description: 'Nữ · Bắc · Giọng clone', clone: true });
    const seconds = fs.statSync(path.join(voicesDir, recordings()[0])).size / 88_200;
    assert.ok(Math.abs(seconds - 8) < 0.1, String(seconds));
    assert.equal((await clone({})).status, 409);
  });

  await t.test('giọng mặc định đứng trước VIENEU_VOICE', async () => {
    process.env.VIENEU_VOICE = 'Thái Sơn';
    assert.equal((await library()).defaultVoice, 'Thái Sơn');
    assert.equal((await post('voices/default', { name: 'Chị Hoa' })).status, 200);
    assert.equal((await library()).defaultVoice, 'Chị Hoa');
    assert.equal((await send('GET', 'machine')).capabilities.defaultVoice, 'Chị Hoa');
    assert.equal((await post('voices/default', { name: 'Không có' })).status, 400);
    assert.equal((await post('voices/default', { name: '' })).status, 400);
  });

  await t.test('giữ clone khi trùng tên, khôi phục hồ sơ thiếu bằng bản ghi', async () => {
    fs.writeFileSync(voicesFile, JSON.stringify({presets: {...builtin.presets, 'Chị Hoa': { description: 'Gốc' }}}));
    const { speechArgs, speakStoryboard } = await import('../dist/backend/modules/video-studio/voices.mjs');
    assert.equal((await library()).voices.length, 3);
    const args = speechArgs('Chị Hoa', 'in.txt', 'out.wav');
    assert.ok(args.includes('--voice-file'));
    const audio = path.join(tmp, 'storyboard.wav');
    await speakStoryboard('Chị Hoa', '**Cảnh** một', audio);
    assert.equal(fs.readFileSync(audio, 'utf8'), 'RIFF Chị Hoa: Cảnh một');
    fs.rmSync(args[args.indexOf('--voice-file') + 1]);
    const gone = await library();
    assert.deepEqual(gone.lost, [{ name: 'Chị Hoa', description: 'Nữ · Bắc · Giọng clone' }]);
    assert.equal(gone.defaultVoice, 'Thái Sơn');
    const before = count('clone');
    for (let i = 0; i < 2; i++) assert.equal((await post('voices/restore', { name: 'Chị Hoa' })).status, 200);
    assert.equal(count('clone'), before + 1);
    const back = await library();
    assert.deepEqual([back.lost, back.defaultVoice, back.voices.length], [[], 'Chị Hoa', 3]);
    fs.writeFileSync(voicesFile, JSON.stringify(builtin));
    assert.equal((await post('voices/restore', { name: 'Trúc Ly' })).status, 404);
  });

  await t.test('chỉ dùng clone cho thư viện, ô chọn giọng và nghe thử', async () => {
    const file = path.join(voicesDir, 'saved.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...saved, clonesOnly: true }));
    assert.deepEqual((await library()).voices.map((v: { name: string }) => v.name), ['Chị Hoa']);
    const machine = (await send('GET', 'machine')).capabilities;
    assert.deepEqual(machine.voices, [{ name: 'Chị Hoa', description: 'Nữ · Bắc · Giọng clone' }]);
    assert.equal(machine.defaultVoice, 'Chị Hoa');
    assert.equal((await post('voices/preview', { voice: 'Thái Sơn' })).status, 400);
    assert.equal((await post('voices/default', { name: 'Trúc Ly' })).status, 400);
  });

  await t.test('chỉ xoá được giọng clone, và chỉ khi không có video đang dựng', async () => {
    const remove = (name: string) => send('DELETE', `voices/${encodeURIComponent(name)}`);
    assert.equal((await remove('Trúc Ly')).status, 404);
    jobs.set('dang-dung', { status: 'running', mode: 'dung-ai', logs: [], createdAt: Date.now() });
    assert.equal((await remove('Chị Hoa')).status, 409);
    jobs.delete('dang-dung');
    assert.equal((await remove('Chị Hoa')).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(voicesFile, 'utf8')), builtin);
    assert.deepEqual(recordings(), []);
    assert.equal((await library()).defaultVoice, '');
    assert.deepEqual((await library()).voices, []);
    assert.equal((await post('voices/preview', {})).status, 400);
  });

  await t.test('giọng gốc đã bị bỏ thì mặc định là giọng còn lại', async () => {
    fs.writeFileSync(path.join(voicesDir, 'saved.json'), JSON.stringify({ clones: [] }));
    delete process.env.VIENEU_VOICE;
    fs.writeFileSync(voicesFile, JSON.stringify({ presets: { 'Duyên Hà My': { description: 'Nữ · Nam · Giọng clone' } } }));
    assert.equal((await library()).defaultVoice, 'Duyên Hà My');
  });

  await t.test('thiếu model Q8 thì không dùng bản Python hoặc FP32', async () => {
    fs.rmSync(weights);
    assert.equal((await library()).installed, false);
    assert.match((await post('voices/preview', {})).error, /Q8/);
  });
});
