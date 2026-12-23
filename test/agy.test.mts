import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agyDenyRules, askAgy, makeAgyImage } from '../dist/backend/modules/social/ai/agy.js';
import { DATA_DIR, ROOT } from '../dist/backend/infrastructure/store.js';
import { RateLimitError } from '../dist/backend/modules/social/ai/webchat/types.js';
import { withTestDb } from './helpers/db.mts';
import { flushDb, getDb, initializeStore } from '../dist/backend/infrastructure/store.js';
import { makeWebMedia, resolveVideoPurpose, webTryOnStatus } from '../dist/backend/modules/social/ai/webchat/run.js';
import { statusInfo } from '../dist/backend/modules/social/ai/tryon.js';

test('agy chỉ được lưu cho research, write, media, tryon', () => {
  const s: Record<string, unknown> = {};
  const agy = { provider: 'agy' };
  applyAiPatch(s, { aiProvider: 'agy', aiUse: { research: agy, write: agy, media: agy, tryon: agy, video: agy, rewrite: agy } });
  assert.equal(s.aiProvider, undefined);
  for (const p of ['research', 'write', 'media', 'tryon'] as const) assert.equal(readAiSettings(s, p).provider, 'agy');
  for (const p of ['video', 'rewrite'] as const) assert.equal(readAiSettings(s, p).provider, '');
  assert.equal(readAiSettings({ aiUse: { video: agy } }, 'video').provider, '');
  assert.equal(readAiSettings({ aiProvider: 'agy' }, 'write').provider, '');
  assert.deepEqual(Object.keys(readAiSettings(s).tabs), ['chatgpt', 'gemini', 'muse']);
});

const ID = '11111111-2222-3333-4444-555555555555';
const result = (extra: object = {}) => JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'xong', conversation_id: ID, usage: { total_tokens: 12 }, ...extra } });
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
  assert.deepEqual(await askAgy(prompt, { run: f.run, brainRoot: brain() }), { text: 'xong', tokens: 12 });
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
    assert.equal(resolveVideoPurpose(), 'video');
    await assert.rejects(makeWebMedia('video', 'x', { purpose: 'media' }), /video/);
    assert.equal(webTryOnStatus().ready, true);
    assert.equal(statusInfo().accountCount, 1);
    process.env.AGY_PATH = path.join(os.tmpdir(), 'khong-co-agy');
    assert.match(webTryOnStatus().problem, /chưa cài/);
  } finally {
    if (before === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = before;
    await flushDb();
  }
}));
