import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';
import { askCodex, makeCodexImage } from '../dist/backend/modules/social/ai/codex.js';
import { RateLimitError } from '../dist/backend/modules/social/ai/webchat/types.js';

const THREAD = '01a2bb5a-1584-7500-abe9-f52caa1ef873';
const lines = (...events: object[]) => events.map((e) => JSON.stringify(e)).join('\n');
const ok = lines(
  { type: 'thread.started', thread_id: THREAD },
  { type: 'item.completed', item: { type: 'agent_message', text: 'đang làm' } },
  { type: 'item.completed', item: { type: 'agent_message', text: ' xong ' } },
  { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } },
);

test('cài đặt ChatGPT cũ đọc thành Codex, riêng video để trống', () => {
  const s = { aiProvider: 'chatgpt', aiUse: { rewrite: { provider: 'chatgpt' }, video: { provider: 'chatgpt' }, media: { provider: 'gemini' } } };
  assert.equal(readAiSettings(s, 'rewrite').provider, 'codex');
  assert.equal(readAiSettings(s, 'video').provider, '');
  assert.equal(readAiSettings({ aiUse: { media: { provider: 'chatgpt' } } }, 'video').provider, '');
  const next: Record<string, any> = {};
  applyAiPatch(next, { aiUse: { write: { provider: 'codex' }, video: { provider: 'codex' }, tryon: { provider: 'chatgpt' } } });
  assert.deepEqual(next.aiUse, { write: { provider: 'codex' } });
});

test('codex: khoá quyền, prompt đi qua stdin, lấy câu trả lời cuối', async () => {
  let args: string[] = [];
  let input = '';
  const out = await askCodex('x'.repeat(40_000), { run: async (a, i) => { args = a; input = i; return ok; } });
  assert.deepEqual(out, { text: 'xong', tokens: 12 });
  assert.equal(input.length, 40_000);
  assert.equal(args.at(-1), '-');
  const line = args.join(' ');
  for (const flag of ['--sandbox read-only', '--ignore-user-config', '--ignore-rules', '--disable shell_tool', '--disable unified_exec']) {
    assert.ok(line.includes(flag), flag);
  }
});

test('codex: lỗi hạn mức và lượt không hoàn tất đều ném lỗi', async () => {
  const fail = lines({ type: 'turn.failed', error: { message: 'usage limit reached' } });
  await assert.rejects(askCodex('a', { run: async () => fail }), RateLimitError);
  await assert.rejects(askCodex('a', { run: async () => '' }), /không trả về kết quả/);
});

test('codex ảnh: đính tệp bằng -i, đọc ảnh theo thread rồi dọn', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-codex-test-'));
  const ref = path.join(root, 'mau.png');
  fs.writeFileSync(ref, 'ref');
  const made = path.join(root, 'out', THREAD);
  let args: string[] = [];
  const image = await makeCodexImage('mèo', {
    files: [ref], imageRoot: path.join(root, 'out'),
    run: async (a) => { args = a; fs.mkdirSync(made, { recursive: true }); fs.writeFileSync(path.join(made, 'a.png'), 'png'); return ok; },
  });
  assert.equal(image.buf.toString(), 'png');
  assert.equal(image.type, 'image/png');
  assert.ok(args.includes('-i'));
  assert.equal(fs.existsSync(made), false);
  await assert.rejects(makeCodexImage('mèo', { imageRoot: path.join(root, 'out'), run: async () => ok }), /không tạo được ảnh/);
  fs.rmSync(root, { recursive: true, force: true });
});
