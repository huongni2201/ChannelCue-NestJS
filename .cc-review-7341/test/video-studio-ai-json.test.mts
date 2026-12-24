import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setWebChatBridge } from '../dist/backend/modules/video-studio/trend-research.mjs';
import { callAiJson, scenesSchema, scriptSchema } from '../dist/backend/modules/video-studio/service.mjs';

delete process.env.GEMINI_API_KEY; // buộc đi qua Browser AI giả bên dưới

const fakeAi = (replies: string[]) => {
  const prompts: string[] = [];
  setWebChatBridge({
    status: () => ({ ready: true, provider: 'chatgpt', providerLabel: 'ChatGPT', accountLabel: '', problem: '', providers: [] }),
    ask: async (prompt) => {
      prompts.push(prompt);
      return { provider: 'chatgpt', text: replies[prompts.length - 1] ?? '' };
    },
  } as never);
  return prompts;
};
afterEach(() => setWebChatBridge(null));

test('callAiJson accepts a valid reply without a second question', async () => {
  const prompts = fakeAi(['{"hook":"Mở đầu","body":["dòng 1","dòng 2"],"cta":null}']);
  const out = await callAiJson('sys', 'user', [], scriptSchema);
  assert.equal(prompts.length, 1);
  assert.deepEqual(out, { hook: 'Mở đầu', body: 'dòng 1\ndòng 2', cta: '' });
});

test('callAiJson asks once more with the reason when the structure is wrong', async () => {
  const prompts = fakeAi(['{"scenes":[]}', '{"scenes":[{"narration":"Cảnh 1","duration":3}]}']);
  const out = await callAiJson('sys', 'user', [], scenesSchema);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /scenes cần ít nhất 1 cảnh/);
  assert.equal(out.scenes[0].duration, 3, 'extra fields must survive validation');
});

test('callAiJson gives up after one repair attempt', async () => {
  const prompts = fakeAi(['{"scenes":[]}', '{"scenes":[]}', '{"scenes":[{"narration":"không bao giờ tới"}]}']);
  await assert.rejects(callAiJson('sys', 'user', [], scenesSchema), /AI trả JSON sai cấu trúc/);
  assert.equal(prompts.length, 2);
});
