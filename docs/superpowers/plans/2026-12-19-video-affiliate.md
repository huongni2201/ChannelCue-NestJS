# Video Affiliate: URL-to-Video, Batch Hook, audio-first, cắt clip — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dán link sản phẩm là có ảnh, thông tin và 4 kịch bản theo góc. Từ một video tạo được 3–10 bản khác nhau ở 3 giây đầu. Âm thanh được cắt lặng, có nhạc nền tự nhỏ lại khi có giọng đọc và có SFX lúc chuyển cảnh. Cuối cùng là cắt video dài của chính mình thành clip ngắn.

**Architecture:** Mọi thứ nằm trong `backend/modules/video-studio`. Các hàm thuần (đọc HTML sản phẩm, dựng lệnh ffmpeg, ghép hook, chọn đoạn clip) đặt trong file `.mts` riêng để test được từ `dist/`. Endpoint mới theo kiểu `@Post(...) @Dung()` trong `controller.mts`. Âm thanh xử lý bằng ffmpeg trong `render-storyboard.mts`, không đụng tới cách Remotion dựng hình.

**Tech Stack:** Remotion 4.0.300, `msedge-tts`, ffmpeg (qua `remotion ffmpeg`), `playwright-core`, zod, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-19-growth-roadmap-design.md` (giai đoạn 2)

## Global Constraints

- Server chỉ tải link sản phẩm thuộc danh sách tên miền cho phép: `shopee.vn`, `s.shopee.vn`, `shp.ee`, `tiktok.com`, `vt.tiktok.com`, `lazada.vn`, `tiki.vn`. Chỉ `https`. Chặn mọi IP nội bộ sau khi theo chuyển hướng.
- Ảnh tải về: tối đa 6 ảnh, mỗi ảnh tối đa 8 MB, `content-type` phải là `image/*`. Lưu vào `PRODUCTS_DIR/<projectId>/`.
- Kịch bản theo góc chỉ dùng dữ liệu có trong trang sản phẩm. Câu lệnh gửi AI phải có dòng: `"Không bịa đánh giá, con số hay tính năng không có trong dữ liệu."`
- Số bản hook: 3–10.
- Endpoint mới đều kiểm `fromOwnPage` như các endpoint `create/*` hiện có.
- Cắt clip chỉ dành cho video người dùng tự tải lên.
- Chạy test: `npm run build:backend && node --test test/<file>.test.mts`.

## Review Focus

1. Shopee hoặc TikTok chặn trình duyệt tự động, trang về rỗng: phải báo `"Không đọc được trang sản phẩm, hãy tải ảnh lên tay"` và không tạo dự án rỗng. Test ở Task 1.
2. Link rút gọn chuyển hướng sang tên miền ngoài danh sách hoặc IP nội bộ: phải từ chối. Test ở Task 1.
3. Giọng đọc toàn khoảng lặng, cắt xong còn 0 giây: phải giữ file gốc. Test ở Task 4.
4. Nhạc nền dài hơn hoặc ngắn hơn video: video giữ đúng độ dài, nhạc ngắn thì lặp lại. Test ở Task 5.
5. Hook dài hơn cảnh đầu: cảnh đầu phải dài ra theo giọng đọc, không bị cắt chữ. Đã có cơ chế "âm thanh trước" trong `render-storyboard.mts`; test ở Task 3 kiểm `withHook` để trống `duration` của cảnh đầu.

---

### Task 1: Đọc trang sản phẩm từ link

**Files:**
- Create: `backend/modules/video-studio/product-url.mts`
- Modify: `backend/modules/video-studio/controller.mts` (endpoint `create/from-url`)
- Test: `test/video-product-url.test.mts`, fixtures `test/fixtures/product-jsonld.html`, `test/fixtures/product-og.html`

**Interfaces:**
- Produces:
  ```ts
  export interface ProductInfo { url: string; title: string; price: number | null; currency: string; description: string; images: string[]; rating: number | null; reviewCount: number | null }
  export const PRODUCT_HOSTS: string[]
  export function assertProductUrl(raw: string): URL                    // ném Error "Chỉ nhận link Shopee, TikTok Shop, Lazada, Tiki"
  export function parseProductHtml(html: string, url: string): ProductInfo
  export async function fetchProductInfo(url: string): Promise<ProductInfo>   // ném Error khi title rỗng
  ```
  Endpoint `POST create/from-url` body `{ url }` trả `{ projectId, product: ProductInfo, referenceFileNames: string[] }`.

- [ ] **Step 1: Viết test fail**

```ts
test('assertProductUrl: nhận shopee https, từ chối http, tên miền lạ, IP', () => {
  assert.equal(assertProductUrl('https://shopee.vn/a-i.1.2').hostname, 'shopee.vn');
  for (const u of ['http://shopee.vn/x', 'https://evil.com/x', 'https://127.0.0.1/x', 'https://shopee.vn.evil.com/x']) assert.throws(() => assertProductUrl(u), /Chỉ nhận link/);
});
test('parseProductHtml: JSON-LD Product', () => {
  const p = parseProductHtml(readFileSync('test/fixtures/product-jsonld.html', 'utf8'), 'https://shopee.vn/x');
  assert.deepEqual([p.title, p.price, p.currency, p.images.length, p.rating], ['Kem chống nắng X', 199000, 'VND', 3, 4.8]);
});
test('parseProductHtml: chỉ có og meta', () => {
  const p = parseProductHtml(readFileSync('test/fixtures/product-og.html', 'utf8'), 'https://tiki.vn/x');
  assert.deepEqual([p.title, p.price, p.images], ['Bình giữ nhiệt Y', 250000, ['https://salt.tikicdn.com/y.jpg']]);
});
test('parseProductHtml: trang rỗng → title rỗng, không ném', () => {
  assert.equal(parseProductHtml('<html></html>', 'https://shopee.vn/x').title, '');
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-product-url.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `product-url.mts`**

- `parseProductHtml`: đọc mọi `<script type="application/ld+json">`, tìm `@type` là `Product` (kể cả nằm trong `@graph`).
- Không có JSON-LD thì dùng `og:title`, `og:image`, `product:price:amount`, `product:price:currency`, `og:description`, cuối cùng là `<title>`.
- Ảnh tương đối thì ghép với `url`. Giữ tối đa 6 ảnh, bỏ trùng.
- `fetchProductInfo`: dùng `chromium.launch({ executablePath: browserExecutable() })` (`backend/modules/social/accounts/profiles.ts`), headless, timeout 30 giây. Sau `goto`, kiểm lại `assertProductUrl(page.url())`. Lấy `page.content()` rồi gọi `parseProductHtml`. Title rỗng thì ném lỗi như Review Focus 1.
- Endpoint: tạo `projectId = randomBytes(16).toString('hex')`. Tải ảnh qua `fetch` với `redirect: 'error'`, kiểm `content-type` và kích thước, lưu `ref-<i>.<ext>`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-product-url.test.mts`
Expected: PASS 4/4.

- [ ] **Step 5: Commit**

`git commit -m "feat(video-studio): đọc trang sản phẩm từ link" -- <các file trên>`

---

### Task 2: Kịch bản theo góc

**Files:**
- Create: `backend/modules/video-studio/angles.mts`
- Modify: `backend/modules/video-studio/controller.mts` (endpoint `create/script-angles`)
- Test: `test/video-angles.test.mts`

**Interfaces:**
- Consumes: `ProductInfo` (Task 1); `callAiJson`, `scriptSchema` (`service.mts`)
- Produces:
  ```ts
  export const ANGLES = { review: "Review thật", compare: "So sánh", pain: "Giải quyết nỗi đau", deal: "Săn deal" } as const
  export type Angle = keyof typeof ANGLES
  export const anglesSchema: z.ZodType<{ scripts: { angle: Angle; hook: string; body: string; cta: string }[] }>
  export function angleUserPrompt(product: ProductInfo, angles: Angle[], durationSec: number): string
  ```
  Endpoint `POST create/script-angles` body `{ projectId, product, angles?, targetDuration }` (mặc định đủ 4 góc; thời lượng 10/15/30/60) trả `{ scripts }`.

- [ ] **Step 1: Viết test fail**

```ts
test('anglesSchema: từ chối góc lạ và mảng rỗng', () => {
  assert.equal(anglesSchema.safeParse({ scripts: [] }).success, false);
  assert.equal(anglesSchema.safeParse({ scripts: [{ angle: 'x', hook: 'a', body: 'b', cta: 'c' }] }).success, false);
});
test('angleUserPrompt: có tên, giá, nhãn từng góc, thời lượng và câu cấm bịa', () => {
  const s = angleUserPrompt({ title: 'Kem X', price: 199000, currency: 'VND', description: 'SPF50', images: [], rating: 4.8, reviewCount: 120, url: 'u' }, ['review', 'deal'], 30);
  for (const part of ['Kem X', '199.000', 'Review thật', 'Săn deal', '30 giây', 'Không bịa đánh giá']) assert.ok(s.includes(part), part);
  assert.equal(s.includes('So sánh'), false);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-angles.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `angles.mts` và endpoint**

- Giá định dạng bằng `toLocaleString('vi-VN')`.
- Endpoint gọi `callAiJson(systemPrompt, angleUserPrompt(...), refImages, anglesSchema)` một lần. `refImages` lấy từ thư mục dự án như `create/script`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-angles.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện (`frontend/src/features/video-studio/create/`)**

- Chế độ "Video sản phẩm" có thêm ô "Dán link sản phẩm" và nút "Lấy thông tin".
- Lấy xong: ảnh vào danh sách ảnh mẫu, `topic` lấy title, rồi hiện 4 thẻ kịch bản. Bấm thẻ nào thì đổ hook/body/cta vào kịch bản.
- Lỗi đọc trang: hiện đúng thông báo và giữ nút tải ảnh tay.
- Thêm action trong `use-product-generation.ts`, theo kiểu các hook `use-*` sẵn có.

- [ ] **Step 6: Kiểm tra build**

Run: `npm run build:frontend`
Expected: không lỗi.

- [ ] **Step 7: Commit**

`git commit -m "feat(video-studio): kịch bản theo 4 góc từ link sản phẩm" -- <các file trên>`

---

### Task 3: Batch Hook

**Files:**
- Create: `backend/modules/video-studio/hook-variants.mts`
- Modify: `backend/modules/video-studio/controller.mts` (endpoints `create/hook-variants`, `create/render-variants`)
- Modify: `backend/modules/video-studio/render-storyboard.mts` (truyền `hookText` vào props)
- Modify: `backend/modules/video-studio/src/Reup.tsx` (`Props.hookText?: string`, chữ to trên cảnh đầu trong 3 giây đầu)
- Test: `test/video-hooks.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface SpecSceneInput { id: string; duration?: number; narration: string; mediaType: string; mediaFileName?: string; fitClip?: boolean }
  export function clampVariantCount(n: unknown): number                                 // 3..10, mặc định 5
  export function withHook(scenes: SpecSceneInput[], hook: { text: string; title: string }): SpecSceneInput[]
  export const hooksSchema: z.ZodType<{ hooks: { text: string; title: string }[] }>     // title ≤ 40 ký tự
  ```
  - `POST create/hook-variants` body `{ topic, body, cta, count }` trả `{ hooks }`.
  - `POST create/render-variants` body là body của `create/render` cộng `hooks: {text,title}[]`. Trả `{ ids: string[] }`, mỗi hook một việc dựng.

- [ ] **Step 1: Viết test fail**

```ts
const scenes = [{ id: 's0', duration: 3, narration: 'cũ', mediaType: 'image', mediaFileName: 'a.png' }, { id: 's1', duration: 4, narration: 'thân', mediaType: 'image' }];
test('withHook: thay lời cảnh đầu, bỏ duration cảnh đầu, giữ nguyên cảnh khác, không sửa mảng gốc', () => {
  const out = withHook(scenes, { text: 'Đừng mua kem chống nắng khi chưa xem cái này', title: 'ĐỪNG MUA VỘI' });
  assert.equal(out[0].narration, 'Đừng mua kem chống nắng khi chưa xem cái này');
  assert.equal(out[0].duration, undefined);
  assert.deepEqual(out[1], scenes[1]);
  assert.equal(scenes[0].narration, 'cũ');
});
test('clampVariantCount', () => { assert.deepEqual([clampVariantCount(1), clampVariantCount(99), clampVariantCount('x')], [3, 10, 5]); });
test('hooksSchema: title dài hơn 40 ký tự bị từ chối', () => {
  assert.equal(hooksSchema.safeParse({ hooks: [{ text: 'a', title: 'x'.repeat(41) }] }).success, false);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-hooks.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `hook-variants.mts` và hai endpoint**

- Tách phần dựng spec trong `renderStoryboard` hiện có thành `buildRenderSpec(t, projectId): RenderSpec` trong `controller.mts`.
- `render-variants` gọi `buildRenderSpec` cho từng `withHook(...)`, ghi `hookText: hook.title` vào spec và đẩy N việc vào `queue`.
- `render-storyboard.mts` chép `spec.hookText` vào `props.json`.
- `Reup.tsx` vẽ `hookText` ở 1/5 trên khung, cỡ 1.4 lần phụ đề, cùng font `FONT`, hiện trong frame 0–90 với `spring` khi vào.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-hooks.test.mts test/studio-create-render.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

- Sau khi có storyboard, thêm nút "Tạo N bản hook" (chọn 3/5/10).
- Hiện danh sách hook, cho sửa trước khi bấm "Xuất N video".
- Theo dõi N việc bằng `useJob` có sẵn. Kết quả đặt tên `hook-1`…`hook-N`.

- [ ] **Step 6: Kiểm tra tay**

Xuất 3 bản từ một storyboard 3 cảnh. Mở 3 file: 3 giây đầu khác chữ và giọng, phần sau giống hệt.

- [ ] **Step 7: Commit**

`git commit -m "feat(video-studio): nhân bản video theo nhiều hook mở đầu" -- <các file trên>`

---

### Task 4: Cắt khoảng lặng giọng đọc

**Files:**
- Create: `backend/modules/video-studio/audio-plan.mts`
- Modify: `backend/modules/video-studio/render-storyboard.mts`
- Test: `test/video-audio-plan.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export const SILENCE_DB = -45
  export function silenceTrimArgs(input: string, output: string): string[]
  export function keepTrimmed(originalSec: number, trimmedSec: number): boolean   // trimmed ≥ 0.3 và ≥ 30% bản gốc
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('silenceTrimArgs: cắt đầu và các đoạn lặng > 0.35s ở -45dB', () => {
  const a = silenceTrimArgs('in.mp3', 'out.mp3');
  assert.deepEqual([a[0], a[1], a.at(-1)], ['-i', 'in.mp3', 'out.mp3']);
  assert.ok(a.join(' ').includes('silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB:stop_duration=0.35'));
});
test('keepTrimmed', () => { assert.deepEqual([keepTrimmed(4, 3.2), keepTrimmed(4, 0.2), keepTrimmed(4, 1)], [true, false, false]); });
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-audio-plan.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `audio-plan.mts` và nối vào `render-storyboard.mts`**

Sau `speak(...)`: `ffmpeg(...silenceTrimArgs(voicePath, trimmed))`. Nếu `keepTrimmed(probe(gốc), probe(cắt))` thì thay file gốc. Đặt trong `try`; lỗi thì giữ file gốc và ghi log.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-audio-plan.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(video-studio): cắt khoảng lặng giọng đọc" -- <các file trên>`

---

### Task 5: Nhạc nền tự nhỏ khi có giọng, SFX khi chuyển cảnh

**Files:**
- Modify: `backend/modules/video-studio/audio-plan.mts`
- Modify: `backend/modules/video-studio/render-storyboard.mts` (bước ffmpeg cuối)
- Modify: `backend/modules/video-studio/controller.mts` (nhận `musicFileName`, dùng `resolveAsset` có sẵn)
- Create: `backend/modules/video-studio/public/sfx/README.md` (ghi chú: người dùng tự đặt `whoosh.mp3`, `pop.mp3` có bản quyền dùng được)
- Test: `test/video-audio-plan.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export function sfxCues(scenes: { giay: number }[], pauseSec: number, transitionSec?: number): number[]   // giây bắt đầu mỗi cảnh trừ cảnh đầu
  export function finalMixArgs(o: { video: string; out: string; music?: string; musicVolume: number; sfx?: { file: string; at: number }[] }): string[]
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('sfxCues: cộng dồn giay+pause, trừ phần chồng chuyển cảnh, bỏ cảnh đầu', () => {
  assert.deepEqual(sfxCues([{ giay: 2 }, { giay: 3 }, { giay: 1 }], 0.25, 1 / 3).map((x) => +x.toFixed(2)), [1.92, 4.83]);
});
test('finalMixArgs: có nhạc → lặp nhạc, sidechaincompress theo giọng, amix duration=first', () => {
  const s = finalMixArgs({ video: 'v.mp4', out: 'o.mp4', music: 'm.mp3', musicVolume: 0.25 }).join(' ');
  for (const part of ['-stream_loop -1', 'volume=0.25', 'sidechaincompress', 'amix=inputs=2:duration=first', 'o.mp4']) assert.ok(s.includes(part), part);
});
test('finalMixArgs: không nhạc, không sfx → giữ nguyên âm thanh, không filter_complex', () => {
  assert.equal(finalMixArgs({ video: 'v.mp4', out: 'o.mp4', musicVolume: 0.25 }).includes('-filter_complex'), false);
});
test('finalMixArgs: sfx → adelay theo mili giây', () => {
  assert.ok(finalMixArgs({ video: 'v.mp4', out: 'o.mp4', musicVolume: 0.25, sfx: [{ file: 'w.mp3', at: 1.92 }] }).join(' ').includes('adelay=1920|1920'));
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-audio-plan.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết hai hàm và thay bước ffmpeg cuối**

- `finalMixArgs` gộp các thông số mã hóa đang có ở `render-storyboard.mts` dòng 147 (`libx264`, `crf 20`, `bt709`, `aac 192k`, `+faststart`), để chỉ còn một lượt ffmpeg.
- Có file `public/sfx/whoosh.mp3` thì thêm SFX tại `sfxCues(...)`; không có thì bỏ qua.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-audio-plan.test.mts test/studio-create-render.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

Trong bước xuất video, thêm ô tải nhạc nền (mp3/m4a, qua `create/assets` có sẵn) và thanh âm lượng nhạc (đã có `musicVolume`).

- [ ] **Step 6: Kiểm tra tay**

Xuất video 3 cảnh có giọng và nhạc. Nghe thấy nhạc nhỏ khi có giọng, to lại ở khoảng nghỉ, video không dài hơn trước.

- [ ] **Step 7: Commit**

`git commit -m "feat(video-studio): nhạc nền tự nhỏ khi có giọng và SFX chuyển cảnh" -- <các file trên>`

---

### Task 6: Cắt video dài thành clip ngắn (làm sau cùng)

**Cần người dùng chốt trước:** cách lấy lời thoại. Mình đề xuất `whisper.cpp` cài sẵn trên máy, khai báo bằng biến `WHISPER_BIN` và `WHISPER_MODEL` (model `ggml-small`). Không có thì tính năng ẩn trong `capabilities()`. Cách này miễn phí, chạy offline và không thêm gói npm.

**Files:**
- Create: `backend/modules/video-studio/clips.mts`
- Modify: `backend/modules/video-studio/controller.mts` (endpoints `clips/start`, `clips/:id`)
- Modify: `backend/modules/video-studio/service.mts` (`capabilities().clips`)
- Test: `test/video-clips.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface Segment { start: number; end: number; text: string }
  export interface Clip { start: number; end: number; title: string; score: number }
  export function parseWhisperJson(json: unknown): Segment[]                 // định dạng -oj của whisper.cpp: transcription[].offsets.from/to (ms)
  export function windowCandidates(segments: Segment[], minSec?: number, maxSec?: number): { start: number; end: number; text: string }[]   // 15..60, ráp theo ranh giới câu
  export function pickClips(scored: Clip[], count: number): Clip[]           // điểm cao trước, không chồng nhau
  export function cutClipArgs(input: string, clip: Clip, out: string, assFile?: string): string[]   // crop=ih*9/16:ih, scale 1080x1920
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('parseWhisperJson đổi ms sang giây', () => {
  assert.deepEqual(parseWhisperJson({ transcription: [{ offsets: { from: 1000, to: 2500 }, text: ' Xin chào' }] }), [{ start: 1, end: 2.5, text: 'Xin chào' }]);
});
test('windowCandidates: mỗi cửa sổ trong 15..60 giây, bắt đầu và kết thúc đúng ranh giới đoạn', () => {
  const segs = Array.from({ length: 40 }, (_, i) => ({ start: i * 5, end: i * 5 + 5, text: `câu ${i}` }));
  for (const w of windowCandidates(segs)) { assert.ok(w.end - w.start >= 15 && w.end - w.start <= 60); assert.equal(w.start % 5, 0); }
});
test('pickClips: lấy điểm cao, bỏ đoạn chồng', () => {
  const out = pickClips([{ start: 0, end: 30, title: 'a', score: 9 }, { start: 10, end: 40, title: 'b', score: 8 }, { start: 50, end: 70, title: 'c', score: 7 }], 2);
  assert.deepEqual(out.map((c) => c.title), ['a', 'c']);
});
test('cutClipArgs: -ss/-to và crop 9:16', () => {
  const s = cutClipArgs('in.mp4', { start: 12, end: 40, title: 't', score: 1 }, 'o.mp4').join(' ');
  for (const p of ['-ss 12', '-to 40', 'crop=ih*9/16:ih', 'scale=1080:1920']) assert.ok(s.includes(p), p);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/video-clips.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `clips.mts` và endpoint**

- Luồng: tải video lên, tách âm thanh 16 kHz mono, chạy `WHISPER_BIN -m WHISPER_MODEL -l vi -oj`, rồi `windowCandidates`.
- AI chấm điểm một lần bằng `callAiJson`, trả `{ scores: { index, score 0..10, title }[] }`, rồi `pickClips(count)`.
- Phụ đề: ghi file `.ass` từ các đoạn trong cửa sổ, từng từ đổi màu theo thời gian chia đều trong đoạn.
- Cắt bằng `cutClipArgs`. Chạy nền theo `queue` và `jobs` như `create/render`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/video-clips.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

Video Studio có thêm tab "Cắt clip": tải video lên, chọn số clip (3/5/10), xem danh sách clip kèm tiêu đề và điểm, rồi tải về hoặc "Mở trong Sửa video".

- [ ] **Step 6: Commit**

`git commit -m "feat(video-studio): cắt video dài thành clip ngắn có phụ đề" -- <các file trên>`
