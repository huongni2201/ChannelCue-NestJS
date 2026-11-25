# Đợt 2: Extension sang TypeScript Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps dùng checkbox (`- [ ]`).

**Goal:** Chuyển extension ChannelCue từ JS rời (`apps/dashboard/assets/channelcue-extension/`, chưa vào git) sang TypeScript có cấu trúc ở `apps/extension/`, build ra thư mục nạp được + `channelcue-extension.zip`, thêm nền tảng ChatGPT/Gemini/Muse để đồng bộ cookie.

**Architecture:** Nguồn `apps/extension/src/` chia theo vai trò (background, platforms, tasks, content, popup, options, shared). `build.mts` chạy Vite (đã có trong repo) một lần cho mỗi điểm vào: `background` dạng ES module, các script còn lại dạng IIFE (content script không dùng được `import`). `dist/` nạp thẳng vào Chrome; zip ghi đè `apps/dashboard/assets/channelcue-extension.zip`. Hành vi giữ nguyên, trừ phần ghi ở "Thay đổi hành vi".

**Tech Stack:** TypeScript 5.9 (strict tắt, như phần JS cũ), Vite 8 (lib mode), `@types/chrome`, `node:zlib` để ghi zip (không thêm phụ thuộc nén).

**Spec:** `docs/superpowers/specs/2026-11-24-group-post-ai-rewrite-design.md` (mục Đợt 2).

## Global Constraints

- Hành vi giữ nguyên: tên message (`SCAN_*`, `SEND_DM`, …), endpoint, alarm, hạn mức ngày (`DAILY_CAPS`) không đổi.
- Thêm nền tảng = thêm một file trong `src/platforms/` + một dòng ở `registry.ts` + `host_permissions`.
- `host_permissions` thêm: `https://chatgpt.com/*`, `https://chat.openai.com/*`, `https://*.google.com/*`, `https://*.meta.ai/*`, `https://meta.ai/*`. Người dùng phải gỡ và nạp lại extension.
- Không thêm phụ thuộc runtime. Dev: `vite`, `typescript`, `@types/chrome` (cùng phiên bản đã dùng ở `apps/dashboard/web`).
- Zip phải tái lập được (cùng nguồn → cùng byte) để `npm test` không làm bẩn git.

## Thay đổi hành vi (có chủ ý)

- `fb-parse` được gộp vào gói `scan.js` (trước là script riêng đặt `globalThis.__rvParse`); tiêm `scan.js` theo yêu cầu không còn thiếu bộ bóc.
- Trùng lặp `normPhones/intentScore` (scan.js và fb-parse.js) gộp vào `shared/lead-text.ts`; `waitTabComplete` (hai bản) gộp một.
- Cookie bắt buộc khớp cả dạng tách `.0/.1` (ChatGPT).

## Review Focus

- Content script không được chứa `import`/`export` sau build (Chrome không nạp được) → test kiểm `dist/content.js`, `scan.js`, `net-hook.js`.
- Mọi tệp manifest trỏ tới phải có trong `dist` và trong zip.
- Gemini dùng cookie `.google.com`: `hosts` chỉ `gemini.google.com` để tab Google khác không bị coi là nền tảng Gemini.
- Cookie ChatGPT tách `.0/.1` vẫn tính là đã đăng nhập.
- `scripting.executeScript({files})` dùng đúng tên `content.js`/`scan.js` (giữ tên đầu ra).

## File Structure

```
apps/extension/
  package.json, tsconfig.json, build.mts, README.md
  static/        manifest.json, popup.html, options.html, popup.css, icons/, LICENSE, NOTICE.txt
  src/shared/    lead-text.ts (phones, intentScore), types.ts (Platform, Settings, Message)
  src/platforms/ registry.ts, facebook.ts tiktok.ts zalo.ts chatgpt.ts gemini.ts muse.ts
  src/background/ index.ts (router + alarms), settings.ts, server-api.ts, sync.ts
  src/tasks/     caps.ts, scan.ts (scanFeed…), messenger.ts (DM), bridge.ts, auto-scan.ts, tabs.ts
  src/content/   index.ts (ghi request/RUN_FETCH), net-hook.ts, fb-parse.ts, scan/{index,dom,relay,feed,comments,groups,bump,detect,dm}.ts
  src/popup/index.ts, src/options/index.ts
test/extension.test.mts
```

### Task 1: Khung build

**Files:** Create `apps/extension/{package.json,tsconfig.json,build.mts}`; Modify `package.json` (scripts), `.gitignore` (không cần: `dist/` đã bị bỏ qua).

**Interfaces:** Produces `npm --prefix apps/extension run build` → `apps/extension/dist/*` + `apps/dashboard/assets/channelcue-extension.zip`; root script `build:extension`.

- [ ] Tạo `package.json` (`type: module`, scripts `build: tsc --noEmit && node build.mts`, `typecheck`), cài `vite@8.3.8 typescript@~5.9.3 @types/chrome`.
- [ ] `build.mts`: xoá `dist`, với mỗi điểm vào gọi `vite.build({ configFile:false, build:{ lib:{entry,formats:[fmt],name}, outDir:"dist", emptyOutDir:false, minify:false } })`; copy `static/` vào `dist/`; ghi zip (tên tệp sắp xếp, mtime cố định, `deflateRawSync`, `zlib.crc32`).
- [ ] Chạy với một `src/background/index.ts` rỗng để thấy `dist/background.js` + zip.
- [ ] Commit.

### Task 2: Chuyển mã (hành vi giữ nguyên)

**Files:** Create toàn bộ `src/**` theo File Structure; chuyển `manifest.json`, html, css, icons, LICENSE, NOTICE sang `static/`.

**Interfaces:** `shared/lead-text.ts` export `allPhones(text): string[]`, `intentScore(text): {buy,sell,kind}`. `platforms/registry.ts` export `PLATFORMS: Record<string, Platform>`, `platformFromUrl(url): string|null`, `missingRequired(platform, cookies): string[]`. `tasks/tabs.ts` export `waitTabComplete(tabId, timeoutMs)`.

- [ ] Cắt `scan.js` theo mục đã có (tiện ích/DOM → `dom.ts`, RELAY → `relay.ts`, HARVEST → `feed.ts`, COMMENTS, GROUPS, BUMP, DETECT, DM, messaging → `index.ts`), `export` các hàm dùng chéo, bỏ IIFE.
- [ ] Tương tự `background.js`, `scanner.js`, `popup.js`, `content.js`, `net-hook.js`, `fb-parse.js`.
- [ ] Manifest: bỏ `fb-parse.js` khỏi `content_scripts`, thêm `host_permissions`, bump version 1.5.0.
- [ ] `npm --prefix apps/extension run build` xanh (tsc + vite).
- [ ] Commit.

### Task 3: Nền tảng là dữ liệu + test

**Files:** `src/platforms/*`, `test/extension.test.mts`, `static/options.html` (bảng cookie vẽ từ registry).

- [ ] Test (đỏ trước): `platformFromUrl("https://www.facebook.com/x") === "facebook"`, `…"https://gemini.google.com/app"` → `gemini`, `"https://mail.google.com"` → `null`; `missingRequired("chatgpt", {"__Secure-next-auth.session-token.0":"a"})` → `[]`; `allPhones("0987 654 321 và +84901234567")` → hai số; `extractPosts` trên JSON giả có `message.text` + `actors` + `permalink_url`.
- [ ] Test build: `dist/manifest.json` mọi tệp tồn tại; `dist/{content,scan,net-hook,popup,options}.js` không có `^import|^export`; zip có `manifest.json`, `background.js`.
- [ ] Hiện thực registry; chạy test xanh; commit.

### Task 4: Nối vào repo

**Files:** `package.json` (`build:web` thêm `build:extension`), `README.md` (mục tiện ích: build, nạp `apps/extension/dist`), xoá thư mục cũ `apps/dashboard/assets/channelcue-extension/` (đã sao lưu).

- [ ] `npm run typecheck && npm run build:extension && node --test test/extension.test.mts test/dashboard-routes.test.mts test/build.test.mts` xanh.
- [ ] Commit nguồn + zip.

## Không làm (ghi lại)

- Chưa kiểm trong Chrome thật (cần nạp tay): nạp `apps/extension/dist`, mở popup, Đồng bộ một tài khoản, quét thử một nhóm.
- Không thêm `identityCookie` vào registry: extension chưa gửi `mode: "upsert"`, thêm là mã chết.
