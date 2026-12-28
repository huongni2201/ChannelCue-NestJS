import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setWebChatBridge } from '../dist/backend/modules/video-studio/trend-research.mjs';
import { writeVideoPrompt } from '../dist/backend/modules/video-studio/prompt-writer.mjs';
import { wantsVideoSkills } from '../dist/backend/infrastructure/video-prompt.js';

delete process.env.GEMINI_API_KEY; // buộc đi qua Browser AI giả bên dưới

const fakeAi = (...replies: object[]) => {
  const prompts: string[] = [];
  setWebChatBridge({
    status: () => ({ ready: true, provider: 'chatgpt', providerLabel: 'ChatGPT', accountLabel: '', problem: '', providers: [] }),
    ask: async (prompt: string) => {
      prompts.push(prompt);
      return { provider: 'chatgpt', text: JSON.stringify(replies[prompts.length - 1] ?? {}) };
    },
  } as never);
  return prompts;
};
afterEach(() => setWebChatBridge(null));

const clips = (n: number) => Array.from({ length: n }, (_, i) => ({ prompt: `SHOT-${i + 1}` }));

test('gộp mọi đoạn thành một văn bản, đoạn nào cũng mang cùng phần nhận diện', async () => {
  const prompts = fakeAi({ identity: 'WOMAN-RED-DRESS', clips: clips(3) });
  const text = await writeVideoPrompt({ idea: 'áo dài Tết', target: 'veo', aspectRatio: '9:16', durationSec: 20, audio: 'with' });
  assert.equal(text.match(/WOMAN-RED-DRESS/g)?.length, 3);
  assert.match(text, /Clip 3\/3 .*9:16[\s\S]*SHOT-3/);
  assert.match(prompts[0], /đúng 3 đoạn/);
  assert.deepEqual([...text.matchAll(/· (\d+)s ·/g)].map((m) => +m[1]), [7, 7, 6], 'tổng các đoạn đúng bằng thời lượng yêu cầu');
  assert.ok(wantsVideoSkills(prompts[0]), 'agy phải được nạp skill video cho việc này');
});

test('AI trả thiếu đoạn thì hỏi lại một lần', async () => {
  const prompts = fakeAi({ identity: 'X', clips: clips(1) }, { identity: 'X', clips: clips(2) });
  assert.match(await writeVideoPrompt({ idea: 'bình nước', target: 'kling', durationSec: 20 }), /Clip 2\/2/);
  assert.equal(prompts.length, 2);
});

test('không có ý tưởng lẫn ảnh, hoặc video quá dài, thì không gọi AI', async () => {
  const prompts = fakeAi();
  await assert.rejects(writeVideoPrompt({ idea: ' ', durationSec: 10 }), /ý tưởng hoặc tải ảnh/);
  await assert.rejects(writeVideoPrompt({ idea: 'x', target: 'veo', durationSec: 600 }), /tối đa/);
  assert.equal(prompts.length, 0);
});
