# Video Studio: AI video làm phần hoàn thiện — kế hoạch

> Làm ngay trong phiên này (superpowers:executing-plans). Không commit khi chưa được yêu cầu.

**Goal:** bỏ phần tool tự hậu kỳ và xuất MP4, AI video làm giọng đọc, phụ đề, nhạc, người dùng copy được prompt.

**Architecture:** prompt dựng ở máy chủ bằng hàm thuần; đường tạo video và đường xem trước dùng chung hàm đó; giao diện dùng chung một thân yêu cầu cho gửi và copy.

**Tech Stack:** NestJS, TypeScript, React, node:test.

**Spec:** `docs/superpowers/specs/2026-12-29-video-studio-ai-does-finishing-design.md`

## Global Constraints

- Giữ 4 tệp đang sửa dở trong `backend/modules/social` và `test/`.
- Prompt copy trùng từng ký tự với prompt gửi.
- Bản nháp cũ trong localStorage vẫn mở được.

## Review Focus

- Bản nháp cũ đang ở bước 4 video dài: hiện bước 3, không trắng trang.
- Cảnh không có lời thoại: prompt không đòi giọng đọc hay phụ đề.
- Máy bật Antigravity: prompt sản phẩm không đòi giọng đọc hay phụ đề.
- Trình duyệt chặn clipboard: vẫn chép tay được.
- Lời thoại nhiều dòng: gộp một dòng, không phá danh sách shot.

## Task 1: Prompt và đường xem trước

**Files:** `backend/modules/video-studio/create-helpers.mts`, `controllers/storyboard.controller.mts`, `ai-edit.mts`, test `test/video-prompt-preview.test.mts`, `test/video-studio-tabs.test.mts`.

**Produces:**
- `sheetVideoPrompt(t: Record<string, any>, provider: string, hasEditor: boolean): string`
- `sceneVideoPrompt(t: Record<string, any>, provider: string): string`
- `POST create/prompt-preview` `{ kind: 'sheet' | 'scene', ...thân yêu cầu tạo }` → `{ prompt }`

- [ ] Viết test đỏ: có lời thoại → `Lời thoại: "..."`, voice-over, subtitles; không lời → `no voice-over`; có editor → `no voice-over`; preview bằng đúng prompt đã gửi.
- [ ] Chuyển phần dựng prompt từ controller vào hai hàm, thêm đường xem trước.
- [ ] Sửa dòng "ChannelCue thêm ở bước xuất" trong prompt Antigravity.

## Task 2: Bỏ đường xuất ở máy chủ

**Files:** xoá `controllers/render.controller.mts`, `hook-variants.mts`; bỏ `buildRenderSpec`; sửa `video-studio.module.mts`, `AGENTS.md` của module; test `video-hooks`, `account-link-hook-video`, `video-export-spec`, `video-render-queue`.

- [ ] Giữ test hàng đợi tắt ứng dụng bằng cách xếp việc thẳng vào `queue`.
- [ ] Giữ `render-storyboard.mts`, `audio-plan.mts` (còn dùng cho `remix.mts`).

## Task 3: Giao diện

**Files:** `frontend/src/features/video-studio/**`: thêm `create/copy-prompt.tsx`; xoá `create/use-export.ts`; `create/step-export.tsx` thành `step-video.tsx`.

**Produces:** `sheetVideoBody(draft, sheetIndex)`, `sceneVideoBody(draft, scene, imageFileName)`, `<CopyPromptButton kind body disabled? />`.

- [ ] Bỏ trường nháp: `logoAssetId`, `transitionStyle`, `musicVolume`, `includeSubtitles`, `voiceover`, `keepClipAudio`, `exportedFile`, `musicFileName`, `musicLabel`, `useOriginalVideo`.
- [ ] Bỏ bước pipeline `export`, bước 4 của video dài, nút tải logo, theo dõi việc xuất.
- [ ] Thêm Copy prompt và Tải video.

## Task 4: Kiểm tra

- [ ] Cập nhật test studio và snapshot (đọc diff), `video-studio-smoke.mts`.
- [ ] `npm run typecheck`, `npm run build`, `npm run build:frontend`, test liên quan rồi toàn bộ.
