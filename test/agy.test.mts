import { defaultTaskModel } from '../dist/shared/ai-video-provider.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewModel } from '../dist/shared/content-review.js';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agyDenyRules, askAgy, makeAgyImage, makeAgyVideoEdit, spawnAgy } from '../dist/backend/modules/social/ai/agy.js';
import { spawn } from 'node:child_process';
import { DATA_DIR, ROOT } from '../dist/backend/infrastructure/store.js';
import { VIDEO_STORYBOARD_DIRECTOR_PREFIX } from '../dist/backend/infrastructure/video-prompt.js';
import { RateLimitError } from '../dist/backend/modules/social/ai/webchat/types.js';
import { withTestDb } from './helpers/db.mts';
import { flushDb, getDb, initializeStore } from '../dist/backend/infrastructure/store.js';
import { setLogSink } from '../dist/backend/infrastructure/logger.js';
import { aiProblem, makeWebMedia, webVideoStatus, webTryOnStatus } from '../dist/backend/modules/social/ai/webchat/run.js';
import { statusInfo } from '../dist/backend/modules/social/ai/tryon.js';

test('agy chỉ được lưu cho research, write, media, tryon, rewrite', () => {
  const s: Record<string, unknown> = {};
  const agy = { provider: 'agy' };
  applyAiPatch(s, { aiProvider: 'agy', aiUse: { research: agy, write: agy, media: agy, tryon: agy, video: agy, rewrite: agy } });
  assert.equal(s.aiProvider, undefined);
  for (const p of ['research', 'write', 'media', 'tryon', 'rewrite'] as const) assert.equal(readAiSettings(s, p).provider, 'agy');
  assert.equal(readAiSettings(s, 'video').provider, '');
  assert.equal(readAiSettings({ aiUse: { video: agy } }, 'video').provider, '');
  assert.equal(readAiSettings({ aiProvider: 'agy' }, 'write').provider, 'agy');
  assert.deepEqual(Object.keys(readAiSettings(s).tabs), ['gemini', 'muse']);
});

const ID = '11111111-2222-3333-4444-555555555555';
const result = (extra: object = {}) => JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'completed', conversation_id: ID, usage: { total_tokens: 12 }, ...extra } });
const FULL = ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'];
const brain = () => fs.mkdtempSync(path.join(os.tmpdir(), 'brain-'));
/** Chạy giả: giữ lại những gì agy sẽ nhận, đọc lock.json trước khi thư mục việc bị xoá. */
function fake(out = result()) {
  const seen = { args: [] as string[], prompt: '', cwd: '', deny: [] as string[] };
  const run = async (args: string[], input: string, cwd: string) => {
    Object.assign(seen, { args, cwd, prompt: JSON.parse(input).message.content, deny: JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8')).permissions.deny });
    return `jetski: ghi chú\n${out}\n`;
  };
  return { seen, run };
}

test('agy: khoá đủ, prompt dài đi qua stdin', async () => {
  const f = fake();
  const prompt = `"nháy"\n${'x'.repeat(40_000)}`;
  assert.deepEqual(await askAgy(prompt, { run: f.run, brainRoot: brain() }), { text: 'completed', tokens: 12 });
  const chosen = fake();
  let args: string[] = [];
  await askAgy(prompt, { model: 'gemini-helium-medium', run: (a, i, c, t) => { args = a; return chosen.run(a, i, c, t); }, brainRoot: brain() });
  assert.equal(args[args.indexOf('--model') + 1], 'gemini-helium-medium');
  assert.equal(f.seen.prompt, prompt);
  assert.ok(f.seen.args.join(' ').length < 1000);
  assert.ok(f.seen.args.includes('--disable-slash-commands'));
  assert.deepEqual(f.seen.deny, FULL);
  assert.equal(fs.existsSync(f.seen.cwd), false);
});

test('agy: có ảnh thì chép vào thư mục việc, mở đọc và cấm thư mục nhạy cảm', async () => {
  const img = path.join(brain(), 'sp.jpg');
  fs.writeFileSync(img, 'x');
  const f = fake();
  await askAgy('viết kịch bản', { files: [img], run: f.run, brainRoot: brain() });
  assert.ok(!f.seen.deny.includes('read_file(*)'));
  for (const d of [path.join(os.homedir(), '.ssh'), ROOT, DATA_DIR]) assert.ok(f.seen.deny.includes(`read_file(${d})`), d);
  for (const r of FULL.slice(1)) assert.ok(f.seen.deny.includes(r), r);
  assert.ok(f.seen.prompt.includes(path.join(f.seen.cwd, 'sp.jpg')));
  assert.ok(!f.seen.prompt.includes(img));
});

test('agy: prompt viết cảnh video được nạp skill qua AGENTS.md, khoá quyền giữ nguyên', async () => {
  const skills = brain();
  fs.mkdirSync(path.join(skills, 'cinematic-direction'));
  fs.writeFileSync(path.join(skills, 'cinematic-direction', 'SKILL.md'), 'CAMERA-RULE');
  let docs = '';
  const f = fake();
  const run: typeof f.run = (args, input, cwd) => {
    const file = path.join(cwd, 'AGENTS.md');
    docs = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    return f.run(args, input, cwd);
  };
  await askAgy(`${VIDEO_STORYBOARD_DIRECTOR_PREFIX}\n\nviết cảnh`, { run, brainRoot: brain(), skillsRoot: skills });
  assert.match(docs, /CAMERA-RULE/);
  assert.deepEqual(f.seen.deny, FULL);
  await askAgy('viết bài', { run, brainRoot: brain(), skillsRoot: skills });
  assert.equal(docs, '');
});

test('agy: tệp thiếu hoặc không phải ảnh thì không gọi; đường dẫn có ngoặc thì không mở quyền', async () => {
  const run = async () => assert.fail('không được gọi agy');
  const txt = path.join(brain(), 'a.txt');
  fs.writeFileSync(txt, 'x');
  await assert.rejects(askAgy('p', { files: [txt], run }), /ảnh/);
  await assert.rejects(askAgy('p', { files: ['khong-co.jpg'], run }), /ảnh/);
  assert.throws(() => agyDenyRules(true, ['C:\\Program Files (x86)\\x']), /quyền đọc/);
});

test('agy: rỗng, hết hạn mức, chưa đăng nhập, không có result đều là lỗi', async () => {
  const bad = (out: string) => askAgy('p', { run: fake(out).run, brainRoot: brain() });
  await assert.rejects(bad(result({ response: '', denied_actions: [{ action: 'read_file' }] })), /không trả lời.*read_file/);
  await assert.rejects(bad(result({ status: 'ERROR', error: 'quota exceeded' })), RateLimitError);
  await assert.rejects(bad(result({ status: 'ERROR', error: 'please sign in' })), /agy login/);
  await assert.rejects(bad('không phải JSON'), /agy/);
});

test('agy: chạy lại đúng một lần khi agy chưa tải xong danh sách model', async () => {
  const stale = result({ status: 'ERROR', response: '', error: 'invalid model selection: model x is not recognized as a known model or custom model in settings' });
  let calls = 0;
  const ask = (...outs: string[]) => {
    calls = 0;
    return askAgy('p', { run: async () => outs[calls++] ?? assert.fail('gọi quá số lần'), brainRoot: brain() });
  };
  assert.equal((await ask(stale, result())).text, 'completed');
  assert.equal(calls, 2);
  await assert.rejects(ask(stale, stale), /not recognized/);
  assert.equal(calls, 2);
});

test('agy: lấy ảnh trong brain rồi xoá đúng thư mục đó', async () => {
  const root = brain();
  fs.mkdirSync(path.join(root, ID));
  fs.writeFileSync(path.join(root, ID, 'a.jpg'), 'anh');
  const r = await makeAgyImage('cốc', { run: fake().run, brainRoot: root });
  assert.equal(r.buf.toString(), 'anh');
  assert.equal(r.type, 'image/jpeg');
  assert.equal(fs.existsSync(path.join(root, ID)), false);
  await assert.rejects(makeAgyImage('cốc', { run: fake().run, brainRoot: root }), /không tạo được ảnh/);
  fs.writeFileSync(path.join(root, 'giu.txt'), 'x');
  await assert.rejects(makeAgyImage('cốc', { run: fake(result({ conversation_id: '..' })).run, brainRoot: root }));
  assert.ok(fs.existsSync(path.join(root, 'giu.txt')));
});

test('agy: máy chủ ảnh hết chỗ (503) thì tự thử lại, hết hạn mức (429) thì dừng ngay', async () => {
  const root = brain();
  const busy = result({ response: 'Không thể tạo ảnh do lỗi từ máy chủ tạo ảnh (HTTP 503): No capacity available for model' });
  let calls = 0;
  const run = async () => {
    if (++calls < 3) return busy;
    fs.mkdirSync(path.join(root, ID), { recursive: true });
    fs.writeFileSync(path.join(root, ID, 'a.jpg'), 'anh');
    return result();
  };
  assert.equal((await makeAgyImage('cốc', { run, brainRoot: root, retryDelaysMs: [1, 1] })).buf.toString(), 'anh');
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(makeAgyImage('cốc', { run: async () => { calls++; return busy; }, brainRoot: root, retryDelaysMs: [1, 1] }), /quá tải.*503/s);
  assert.equal(calls, 3);

  calls = 0;
  const spent = result({ response: 'Lỗi hết hạn mức (RESOURCE_EXHAUSTED - HTTP 429): Your quota will reset after 1h50m22s.' });
  await assert.rejects(makeAgyImage('cốc', { run: async () => { calls++; return spent; }, brainRoot: root, retryDelaysMs: [1, 1] }),
    (e: Error) => e instanceof RateLimitError && /1h50m22s/.test(e.message));
  assert.equal(calls, 1);
});

test('agy: xoá cả thư mục agy phụ của đúng việc này, kể cả khi việc lỗi', async () => {
  for (const extra of [{}, { status: 'ERROR', error: 'hỏng' }]) {
    const root = brain();
    const conversation = (id: string, sender: string) => {
      const dir = path.join(root, id, '.system_generated', 'messages');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ sender, recipient: id }));
      fs.writeFileSync(path.join(dir, 'read.json'), 'null');
      return path.join(root, id);
    };
    const child = conversation('22222222-2222-3333-4444-555555555555', ID);
    const other = conversation('33333333-2222-3333-4444-555555555555', '44444444-2222-3333-4444-555555555555');
    await askAgy('p', { run: fake(result(extra)).run, brainRoot: root }).catch(() => {});
    assert.equal(fs.existsSync(child), false);
    assert.equal(fs.existsSync(other), true);
  }
});

test('agy: chạy lần lượt, việc đầu lỗi không chặn việc sau', async () => {
  let live = 0, max = 0, n = 0;
  const run = async () => {
    max = Math.max(max, ++live);
    await new Promise((r) => setImmediate(r));
    live--;
    if (++n === 1) throw new Error('agy chạy quá giờ');
    return result();
  };
  const root = brain();
  const [a, b] = await Promise.allSettled([askAgy('1', { run, brainRoot: root }), askAgy('2', { run, brainRoot: root })]);
  assert.equal(max, 1);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'fulfilled');
});

test('agy: video không rơi vào agy, thử đồ sẵn sàng không cần tài khoản', withTestDb(async () => {
  await initializeStore();
  const before = process.env.AGY_PATH;
  try {
    process.env.AGY_PATH = process.execPath;
    getDb().settings.aiUse = { media: { provider: 'agy' }, research: { provider: 'agy' } };
    assert.equal(aiProblem('rewrite'), '');
    assert.equal(webVideoStatus().provider, '');
    await assert.rejects(makeWebMedia('video', 'x', { purpose: 'media' }), /video/);
    assert.equal(webTryOnStatus().ready, true);
    assert.equal(statusInfo().accountCount, 1);
    process.env.AGY_PATH = path.join(os.tmpdir(), 'khong-co-agy');
    assert.match(aiProblem('rewrite'), /chưa cài/);
    assert.match(webTryOnStatus().problem, /chưa cài/);
  } finally {
    if (before === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = before;
    await flushDb();
    // DB tạm đóng ngay sau test này: log của test sau mà còn ghi vào kho sẽ thử lưu mãi, node không thoát.
    setLogSink(null);
  }
}));

/** Chương trình giả cho spawnAgy: chạy `script` bằng node. */
const node = (script: string, timeoutMs: number) => spawnAgy(process.execPath, ['-e', script], '', os.tmpdir(), timeoutMs, 300);
/** Tiến trình con sống lâu, giữ nguyên stdout/stderr của cha; ghi pid ra `pidFile`. */
const helper = (pidFile: string) => `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 20000)'], { stdio: 'inherit', detached: true, windowsHide: true }); c.unref(); require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));`;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const kill = (pidFile: string) => { try { process.kill(Number(fs.readFileSync(pidFile, 'utf8'))); } catch { /* đã thoát */ } };

test('agy: đã có kết quả thì không chờ tiến trình con còn giữ stdout', async () => {
  const pidFile = path.join(brain(), 'pid');
  const started = Date.now();
  try {
    const out = await node(`${helper(pidFile)} console.log(${JSON.stringify(result())});`, 8000);
    assert.match(out, /"SUCCESS"/);
    assert.ok(Date.now() - started < 5000, `mất ${Date.now() - started}ms`);
  } finally { kill(pidFile); }
});

test('agy: quá giờ thì dừng cả cây tiến trình và trả lỗi ngay', async () => {
  const pidFile = path.join(brain(), 'pid');
  const started = Date.now();
  try {
    await assert.rejects(node(`${helper(pidFile)} setTimeout(() => {}, 20000);`, 1500), /quá giờ/);
    assert.ok(Date.now() - started < 6000, `mất ${Date.now() - started}ms`);
    // taskkill chạy nền: máy đang bận thì tiến trình con chết muộn hơn lúc agy trả lỗi.
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    const killed = Date.now();
    while (alive(pid) && Date.now() - killed < 10_000) await new Promise((r) => setTimeout(r, 100));
    assert.equal(alive(pid), false);
  } finally { kill(pidFile); }
});

test('agy: bấm dừng thì giết tiến trình ngay, không chờ hết giờ', async () => {
  const started = Date.now();
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 300);
  await assert.rejects(spawnAgy(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], '', os.tmpdir(), 15_000, 300, stop.signal), /đã dừng/);
  assert.ok(Date.now() - started < 8000, `mất ${Date.now() - started}ms`);
  await assert.rejects(spawnAgy(process.execPath, ['-e', ''], '', os.tmpdir(), 1000, 300, stop.signal), /đã dừng/);
});

test('agy: không có result thì lấy lỗi từ stderr, kể cả khi stdout đã có dòng khác', async () => {
  const init = `console.log('{"event":"init","prompt":"please sign in"}');`;
  await assert.rejects(node(`${init} console.error('RESOURCE_EXHAUSTED quota'); process.exitCode = 1;`, 8000), RateLimitError);
  await assert.rejects(node(`console.log('You are not logged in. Please sign in.'); process.exitCode = 1;`, 8000), /agy login/);
  await assert.rejects(node(`${init} process.exitCode = 3;`, 8000), /mã 3/);
});

test('agy: không dọn được thư mục vẫn trả kết quả', async () => {
  const root = brain();
  fs.mkdirSync(path.join(root, ID));
  fs.writeFileSync(path.join(root, ID, 'a.jpg'), 'anh');
  const held: ReturnType<typeof spawn>[] = [];
  let jobDir = '';
  const run = async (_args: string[], _input: string, cwd: string) => {
    jobDir = cwd;
    // Windows không xoá được thư mục đang là thư mục làm việc của một tiến trình.
    for (const dir of [cwd, path.join(root, ID)]) held.push(spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 20000)'], { cwd: dir, stdio: 'ignore' }));
    await new Promise((r) => setTimeout(r, 300));
    return result();
  };
  try {
    assert.equal((await makeAgyImage('cốc', { run, brainRoot: root })).buf.toString(), 'anh');
  } finally {
    const gone = held.map((c) => new Promise((r) => c.once('exit', r)));
    held.forEach((c) => c.kill());
    await Promise.all(gone);
    fs.rmSync(jobDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('agy: thư mục dữ liệu đặt ở chỗ khác cũng bị cấm đọc', () => {
  const names = ['CHAT_HUB_DATA', 'VIDEO_STUDIO_DATA', 'CHANNELCUE_DB', 'LOG_DIR'] as const;
  const before = names.map((n) => process.env[n]);
  try {
    const dirs = names.map(() => brain());
    names.forEach((n, i) => { process.env[n] = n === 'CHANNELCUE_DB' ? path.join(dirs[i], 'x.db') : dirs[i]; });
    const deny = agyDenyRules(true);
    for (const d of dirs) assert.ok(deny.includes(`read_file(${d})`), d);
  } finally {
    names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; });
  }
});

test('agy dựng video: được chạy lệnh, chỉ ghi trong thư mục việc, vẫn cấm mạng và thư mục nhạy cảm', async () => {
  const src = path.join(brain(), 'goc.mp4');
  fs.writeFileSync(src, 'video-goc');
  const second = path.join(brain(), 'hai.mp4');
  fs.writeFileSync(second, 'clip-hai');
  const out = path.join(brain(), 'ra.mp4');
  let seen = { args: [] as string[], input: '', cwd: '', rules: { allow: [] as string[], deny: [] as string[] }, prompt: '' };
  const run = async (args: string[], input: string, cwd: string) => {
    seen = { args, cwd, input: [1, 2].map((n) => fs.readFileSync(path.join(cwd, `clip-${n}.mp4`), 'utf8')).join('|'), prompt: JSON.parse(input).message.content,
      rules: JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8')).permissions };
    fs.writeFileSync(path.join(cwd, 'output.mp4'), 'video-moi');
    return result();
  };
  assert.deepEqual(await makeAgyVideoEdit([src, second], out, 'dựng lại', { run, brainRoot: brain() }), { tokens: 12 });
  assert.equal(fs.readFileSync(out, 'utf8'), 'video-moi');
  assert.equal(seen.input, 'video-goc|clip-hai');
  assert.equal(seen.prompt, 'dựng lại');
  assert.deepEqual(seen.rules.allow, ['command(*)', `write_file(${seen.cwd})`, 'read_file(*)']);
  for (const r of ['read_url(*)', 'execute_url(*)', 'mcp(*)']) assert.ok(seen.rules.deny.includes(r), r);
  for (const d of [path.join(os.homedir(), '.ssh'), ROOT, DATA_DIR]) assert.ok(seen.rules.deny.includes(`read_file(${d})`), d);
  // Skill và VieNeu của người dùng nằm trong ~/.gemini.
  assert.ok(!seen.rules.deny.includes(`read_file(${path.join(os.homedir(), '.gemini')})`));
  assert.ok(!seen.args.includes('--disable-slash-commands'), 'skill phải được nạp');
  assert.equal(fs.existsSync(seen.cwd), false);
});

test('agy dựng video: không có output.mp4 là lỗi, kèm câu agy trả lời', async () => {
  const src = path.join(brain(), 'goc.mp4');
  fs.writeFileSync(src, 'x');
  const out = path.join(brain(), 'ra.mp4');
  await assert.rejects(makeAgyVideoEdit([src], out, 'p', { run: fake().run, brainRoot: brain() }), /không xuất được video.*completed/);
  assert.equal(fs.existsSync(out), false);
});

test('lỗi của agy không mang email ra ngoài', async () => {
  const clean = (error: Error) => !error.message.includes('@example.com') && error.message.includes('[email]');
  const failed = fake(result({ status: 'ERROR', error: 'token of chu@example.com expired' }));
  await assert.rejects(askAgy('p', { run: failed.run, brainRoot: brain() }), clean);
  await assert.rejects(askAgy('p', { run: fake('crash for chu@example.com').run, brainRoot: brain() }), clean);
});

test('model hội đồng: theo việc và AI, bỏ giá trị lạ, chuỗi rỗng trả về mặc định', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { reviewModels: { write: { chatgpt: 'gpt-6.2-sol:high', claude: 'opus:max" -c y', agy: 'claude-opus-5-5-high' }, check: { claude: 'opus:max' }, la: { claude: 'opus' } } });
  assert.deepEqual(s.reviewModels, { write: { chatgpt: 'gpt-6.2-sol:high' }, review: {}, revise: {}, check: { claude: 'opus:max' }, ask: {} });
  applyAiPatch(s, { reviewModels: { write: { chatgpt: '' } } });
  assert.deepEqual(s.reviewModels, { write: {}, review: {}, revise: {}, check: { claude: 'opus:max' }, ask: {} });
  applyAiPatch(s, { browserHeadless: true });
  assert.equal(reviewModel(s.reviewModels, 'check', 'claude'), 'opus:max');
  assert.equal(reviewModel(undefined, 'write', 'agy'), '');
});

test('model theo việc: chỉ nhận model trong danh sách, chuỗi rỗng trả về mặc định', () => {
  const s: Record<string, unknown> = {};
  applyAiPatch(s, { aiModels: { rewrite: 'gemini-helium-medium', post: '--settings', __proto: 'gemini-helium-low' } });
  assert.deepEqual(s.aiModels, { rewrite: 'gemini-helium-medium' });
  applyAiPatch(s, { aiModels: { rewrite: '' } });
  assert.deepEqual(s.aiModels, {});
  assert.equal(defaultTaskModel('reply-suggest'), 'gemini-helium-medium');
  assert.equal(defaultTaskModel('post'), 'gemini-4-neon-medium');
});
