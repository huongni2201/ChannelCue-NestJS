# Antigravity (`agy`) Provider Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng chọn được `agy` cho việc nghiên cứu, viết, tạo ảnh và thử đồ.

**Architecture:** Một module chạy `agy` mỗi việc một tiến trình (`ai/agy.ts`). `askWebChat` và `makeWebMedia` rẽ sang đó khi việc được cấu hình `agy`, nên nơi gọi không đổi. Video và viết lại cho nhiều nhóm giữ đường trình duyệt.

**Tech Stack:** Node (`child_process`, không thêm thư viện), TypeScript, `node:test`, React.

**Spec:** `docs/superpowers/specs/2026-12-23-agy-provider-design.md`

## Global Constraints

- Làm trong worktree riêng, nhánh `feat/agy-provider`; chép spec và plan vào đó. Cây `main` đang có phiên khác dùng, không đổi nhánh ở đó. Chỉ `git add` tệp nêu trong task.
- `docs/superpowers/plans/2026-12-23-video-ai-orchestration.md` (phiên khác) cũng sửa `run.ts`, `pool.ts`: xem nó đã code chưa trước Task 3.
- TypeScript strict, không `as any`. Lỗi hiện cho người dùng viết tiếng Việt.
- Model: `gemini-4-neon-medium`. Luật cấm mặc định: `read_file(*)`, `write_file(*)`, `command(*)`, `read_url(*)`, `execute_url(*)`, `mcp(*)`.
- Prompt đi qua stdin, không bao giờ nằm trong tham số dòng lệnh.
- Test tự động không gọi `agy` thật, không mở mạng.
- Test import từ `dist/`: chạy `npm run typecheck` và `npm run build` trước `node --test`.
- Không để output build (`frontend/build/index.html`, `frontend/assets/channelcue-extension.zip`) vào commit.

## Review Focus

- `agy` trả `SUCCESS` nhưng rỗng (bị từ chối quyền): phải báo lỗi, không lưu bài rỗng.
- Prompt dài trên 32.000 ký tự, có dấu nháy và xuống dòng: vẫn đến đủ.
- Hai việc cùng lúc, việc đầu lỗi hoặc quá giờ: việc sau vẫn chạy.
- Đường dẫn cần cấm có dấu ngoặc: `agy` bỏ qua luật không đọc được, nên phải từ chối mở quyền đọc.
- Tệp đính kèm không tồn tại hoặc không phải ảnh: báo lỗi trước khi gọi `agy`, không mở quyền đọc.

---

### Task 1: `agy` trong thiết lập AI

**Files:**
- Modify: `backend/modules/social/ai/webchat/settings.ts`, `pool.ts`, `index.ts`, `run.ts`
- Modify: `backend/modules/social/accounts/accounts.ts`, `social/post-rewrite.ts`, `social/marketing-rotations.ts`
- Test: `test/agy.test.mts` (mới)

**Interfaces (Produces, trong `settings.ts`):**
- `type WebProvider = "chatgpt" | "gemini" | "muse"`; `type Provider = WebProvider | "agy"`
- `WEB_PROVIDERS: readonly WebProvider[]`; `PROVIDERS: readonly Provider[]` (gồm `agy`); `PROVIDER_LABELS.agy = "Antigravity (agy)"`
- `isWebProvider(v: unknown): v is WebProvider`
- `providerAllowed(v: unknown, purpose: Purpose): v is Provider` — `agy` chỉ hợp lệ với `research`, `write`, `media`, `tryon`
- `AiSettings.tabs: Record<WebProvider, number>`

- [ ] **Step 1: Viết test**

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAiPatch, readAiSettings } from '../dist/backend/modules/social/ai/webchat/settings.js';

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
```

- [ ] **Step 2:** `npm run build && node --test test/agy.test.mts` — Expected: FAIL (`'' !== 'agy'`).
- [ ] **Step 3:** Cài đặt theo Interfaces. `aiProvider` chung và `aiTabs` chỉ nhận `WebProvider`. `openBalanced`, `aiCapacity`, `driverFor` nhận `WebProvider`; nơi gọi thu hẹp kiểu bằng `isWebProvider` (không ép kiểu). `checkAccount` dùng `WEB_PROVIDERS`.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --test test/agy.test.mts test/webchat.test.mts test/tryon.test.mts` — Expected: PASS.
- [ ] **Step 5:** Commit các tệp trên: `feat: agy as an AI provider setting`.

### Task 2: Module chạy `agy`

**Files:**
- Create: `backend/modules/social/ai/agy.ts`
- Test: `test/agy.test.mts`

**Interfaces (Produces):**
```ts
export const AGY_MODEL = "gemini-4-neon-medium";
export type AgyRun = (args: string[], input: string, cwd: string, timeoutMs: number) => Promise<string>; // trả stdout
export interface AgyOptions { files?: string[]; timeoutMs?: number; run?: AgyRun; brainRoot?: string }
export function agyPath(env?: NodeJS.ProcessEnv): string; // "" khi không có; có env.AGY_PATH thì chỉ xét đường đó
export function agyDenyRules(allowRead: boolean, dirs?: string[]): string[]; // dirs: thư mục cấm đọc, mặc định theo spec
export function askAgy(prompt: string, opts?: AgyOptions): Promise<{ text: string; tokens: number }>;
export function makeAgyImage(prompt: string, opts?: AgyOptions): Promise<{ buf: Buffer; type: string; tokens: number }>;
```

Quyết định:
- `agyPath`: `PATH`, rồi `%LOCALAPPDATA%\agy\bin\agy.exe`.
- Tham số: `--settings <job>/lock.json --model <AGY_MODEL> --disable-slash-commands --input-format stream-json --output-format stream-json --print-timeout <giây>s`. `lock.json` = `{"permissions":{"deny":[...]}}`.
- stdin: một dòng `{"event":"user","message":{"content":...}}`, rồi đóng. Kết quả: dòng JSON cuối có `event: "result"`; bỏ qua dòng khác.
- Thư mục việc: `mkdtemp` trong `os.tmpdir()`, xoá trong `finally`. Quá `timeoutMs + 5s` thì kill đúng tiến trình con. Mặc định: chữ 180s, ảnh 300s. Xếp hàng bằng một chuỗi promise.
- `askAgy` có `files`: chỉ nhận `.jpg .jpeg .png .webp` đang tồn tại, chép vào thư mục việc, ghi đường dẫn bản chép vào prompt, `allowRead = true`.
- `makeAgyImage`: luôn `allowRead = false`; ghi đường dẫn gốc theo đúng thứ tự, dặn đưa thẳng cho công cụ tạo ảnh và không tự mở. Ảnh là tệp mới nhất (`.jpg`/`.png`) trong `brainRoot/<conversation_id>`; mặc định `~/.gemini/antigravity-cli/brain`.
- Chỉ đọc và xoá `brainRoot/<conversation_id>` khi id khớp dạng UUID; xoá sau mỗi việc.
- Lỗi: không có chương trình → `chưa cài Antigravity CLI (agy)`; lỗi khớp `/login|sign ?in|unauthenticated/i` → `agy chưa đăng nhập, chạy: agy login`; khớp `/quota|rate.?limit|RESOURCE_EXHAUSTED|429/i` → `RateLimitError`; `response` rỗng → `agy không trả lời` kèm tên quyền bị từ chối (`denied_actions`); không có ảnh → `agy không tạo được ảnh: <response>`. (Chuỗi lỗi đăng nhập và hạn mức thật chưa quan sát được.)

- [ ] **Step 1: Viết test** (thêm vào `test/agy.test.mts`)

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agyDenyRules, askAgy, makeAgyImage } from '../dist/backend/modules/social/ai/agy.js';
import { DATA_DIR, ROOT } from '../dist/backend/infrastructure/store.js';
import { RateLimitError } from '../dist/backend/modules/social/ai/webchat/types.js';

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
```

- [ ] **Step 2:** `npm run build && node --test test/agy.test.mts` — Expected: FAIL (không có module `agy.js`).
- [ ] **Step 3:** Viết `agy.ts` theo Interfaces và Quyết định. `run` mặc định dùng `spawn` không qua shell.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --test test/agy.test.mts` — Expected: PASS.
- [ ] **Step 5:** Commit: `feat: run agy jobs with locked permissions`.

### Task 3: Nối vào các việc AI

**Files:**
- Modify: `backend/modules/social/ai/webchat/run.ts`, `social/post-rewrite.ts` (`aiProblem`), `ai/tryon.ts` (`statusInfo`)
- Test: `test/agy.test.mts`

**Interfaces:** Consumes `agyPath`, `askAgy`, `makeAgyImage`, `AGY_MODEL`. Chữ ký `askWebChat`, `makeWebMedia` và cầu nối trong `app.module.ts` giữ nguyên; `provider` trả về là `"agy"`.

- [ ] **Step 1: Viết test**

```ts
import { withTestDb } from './helpers/db.mts';
import { flushDb, getDb, initializeStore } from '../dist/backend/infrastructure/store.js';
import { makeWebMedia, resolveVideoPurpose, webTryOnStatus } from '../dist/backend/modules/social/ai/webchat/run.js';
import { statusInfo } from '../dist/backend/modules/social/ai/tryon.js';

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
```

- [ ] **Step 2:** `npm run build && node --test test/agy.test.mts` — Expected: FAIL (`'media' !== 'video'`).
- [ ] **Step 3:** Cài đặt:
  - `aiProblem`: với `agy` trả `chưa cài Antigravity CLI (agy)` khi `agyPath()` rỗng, không đếm tài khoản.
  - `resolveVideoPurpose`: bỏ qua mục `media`/`research` đang là `agy`.
  - `askWebChat`, `makeWebMedia`: nhà cung cấp là `agy` thì gọi `askAgy`/`makeAgyImage` (truyền `files`, `timeoutMs`); video với `agy` ném `agy không tạo được video`. Ghi `recordAiUsage(purpose, "agy", AGY_MODEL, "api_calls", 1)` và `"tokens"`.
  - `webChatStatus.accountLabel`: `đăng nhập agy trên máy`. `statusInfo.accountCount`: 1 khi `agy` sẵn sàng.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --test test/*.test.mts` — Expected: PASS. Test nào đã lỗi sẵn trên `main` thì ghi lại, không sửa ở đây.
- [ ] **Step 5:** Commit: `feat: route writing, research, images and try-on to agy`.

### Task 4: Giao diện

**Files:**
- Modify: `frontend/src/features/system/ai-settings.tsx`
- Modify: `frontend/src/features/javis/write.tsx`, `brain.tsx`, `tryon/model.ts`, `tryon/result.tsx`

- [ ] **Step 1:** `ai-settings.tsx`: thẻ `research`, `write`, `media`, `tryon` thêm lựa chọn `Antigravity (agy)`; `video`, `rewrite` không có. Ô số tab không đổi. Thẻ `video` không lấy `media` là `agy` làm mặc định. Khi chọn `agy`, thay dòng đếm tài khoản bằng: `Dùng lần đăng nhập agy trên máy. Khi viết kèm ảnh, agy được đọc tệp ngoài các thư mục nhạy cảm.`
- [ ] **Step 2:** Thêm `agy: "Antigravity (agy)"` vào ba `PROVIDER_NAME`. `brain.tsx`: `agy` tính là sẵn sàng khi không có tài khoản. `write.tsx`: nhãn video không rơi về `media` là `agy`; bỏ chữ "qua trình duyệt" khi là `agy`. `result.tsx`: với `agy` không nói "Trình duyệt tự động".
- [ ] **Step 3:** `npm run build:frontend` — Expected: không lỗi. Mở dashboard bằng DB tạm (`REVID_DATA_DIR`), kiểm bốn thẻ có `agy`, hai thẻ không, lưu rồi tải lại vẫn đúng.
- [ ] **Step 4:** `git checkout -- frontend/build/index.html`, commit các tệp nguồn: `feat(web): choose agy per AI task`.

### Task 5: Thử thật và ghi tài liệu

**Files:**
- Modify: `backend/modules/social/AGENTS.md`, `docs/superpowers/specs/2026-12-23-agy-provider-design.md`

- [ ] **Step 1:** Hỏi người dùng trước (tốn hạn mức). Từ app, dùng dữ liệu giả: một bài viết, một nghiên cứu, một ảnh, một lượt thử đồ (ma-nơ-canh), một kịch bản kèm ảnh sản phẩm. Expected: cả năm ra kết quả.
- [ ] **Step 2:** Với tệp mồi vô hại: công cụ trình duyệt sẵn có bị chặn; thư mục cấm có khoảng trắng và dấu tiếng Việt vẫn bị chặn; `write_file` bị chặn. Ghi kết quả vào mục "Đã thử trên máy" của spec; điểm nào không chặn được thì dừng và báo người dùng.
- [ ] **Step 3:** Thêm vào `social/AGENTS.md`: `ai/agy.ts` luôn chạy với luật cấm; chỉ việc chữ có ảnh được mở đọc tệp; đổi luật phải sửa test và spec.
- [ ] **Step 4:** Commit: `docs: record agy verification and permission rule`.
