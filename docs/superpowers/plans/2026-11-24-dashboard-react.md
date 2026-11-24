# Dashboard React Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển dashboard chính (`public/*.ts`, ~4300 dòng TS thuần) sang Vite + React + Tailwind + shadcn/ui, từng tab một, app luôn chạy được.

**Architecture:** Vỏ React mới ở `/` (sidebar, topbar, trạng thái server). Mỗi tab là một mục trong bảng đăng ký `tabs`: hoặc component React, hoặc `legacy` = `<iframe src="/cu/#<tab>">` chạy giao diện cũ. Giao diện cũ giữ nguyên tệp trong `public/`, chỉ đổi đường vào từ `/` sang `/cu/` và thêm chế độ "nhúng" (ẩn sidebar/topbar). Build ra MỘT tệp `apps/dashboard/index.html` đã commit (giống `apps/kenh-chat/quan-tri.html`).

**Tech Stack:** Vite 8, React 19, Tailwind 4, shadcn/ui (new-york), `vite-plugin-singlefile` — đúng phiên bản trong `apps/kenh-chat/web/package.json`.

**Spec:** `docs/superpowers/specs/2026-11-24-dashboard-react-design.md`

## Global Constraints

- Cùng stack, cùng phiên bản với `apps/kenh-chat/web` (react 19.3.1, tailwindcss 4.3.5, vite 8.3.8, typescript ~5.9.3). Ghim phiên bản chính xác, không dùng `^`.
- Đầu ra build: một tệp `apps/dashboard/index.html`, đã commit. Khách cài KHÔNG phải build giao diện.
- Không đổi API server `/api/*`, không đổi bộ cài/cấp phép, không đụng iframe Kênh Chat và Dựng video.
- Không đổi bố cục/chức năng của tab khi chuyển (đổi chỉ khi shadcn buộc phải thế).
- Tên mã, biến, hàm mới bằng tiếng Anh (commit `59623d5` đã đổi tên nội bộ sang tiếng Anh); chữ hiển thị giữ tiếng Việt nguyên văn.
- Mỗi tab xong = một commit riêng; không commit khi `npm run typecheck` hoặc `npm test` đỏ.
- Mỗi tab phải mở thử trên trình duyệt thật (skill `run`) trước khi coi là xong; kiểm không chỉ "render được" mà từng nút của tab cũ.
- Không thêm framework test. Kiểm bằng typecheck, test node có sẵn và mở thử trình duyệt (xem Review Focus).
- Menu của vỏ mới phải khớp menu legacy SAU khi `public/khung.ts` chạy (không phải `index.html` thô): ẩn `jv-brain`, `jv-hooks`, `ops`; đổi tên `kenh-chat` → "Zalo · Telegram" (đặt trước `jv-chatbot`), `lab-biz` → "◈ Hồ sơ thương hiệu", `lab-research` → "⌕ Nghiên cứu trước khi đăng" (đặt trước `jv-write`), `jv-skills` → "✧ Mẫu bài viết".

## Review Focus

- Tab legacy trong iframe đổi state (tài khoản, hàng đợi) → huy hiệu sidebar của vỏ lệch. Mong đợi: vỏ poll lại ≤ 4 giây (như `setInterval` 4000 ms ở `app.ts`) nên tự khớp.
- Mở `/#<tab>` trực tiếp hoặc F5 → vào đúng tab, không về Tổng quan. Tab không tồn tại → về Tổng quan.
- Tab legacy bị unmount rồi mở lại → iframe không tải lại từ đầu (giữ `keepMounted` cho iframe) để không mất form đang gõ.
- Tab có `setInterval`/`timer` (agent, engage, orchestrator, duyệt) → chuyển tab khác phải dừng timer (cũ: `onTab` gọi `clearTimeout`); không rò timer sau khi unmount.
- API lỗi (server tắt) → vỏ hiện "Mất kết nối" + chấm đỏ như cũ, không trắng trang.
- Nút "＋ Tạo bài" và "↻ Làm mới" ở topbar khi tab hiện tại vẫn là legacy → vẫn làm đúng việc (xem Task 2).

---

## File Structure

```
apps/dashboard/
  index.html                 # build output (committed)
  web/
    package.json, tsconfig.json, vite.config.ts, components.json, index.html
    src/
      main.tsx, App.tsx, index.css
      lib/api.ts             # api<T>(method, path, body?) ; ApiError
      lib/types.ts           # kiểu của /api/state, /api/ops
      lib/utils.ts           # cn
      app-context.tsx        # AppContext + useApp()
      hooks/use-app-state.ts # tải /api/state + /api/ops, poll 4000 ms
      hooks/use-badges.ts    # đếm cho sidebar
      components/shell/{sidebar.tsx,topbar.tsx,status-line.tsx}
      components/ui/*        # sao chép từ kenh-chat/web (+ dialog, select, ... khi cần)
      components/legacy-frame.tsx
      tabs/registry.tsx      # bảng đăng ký tab (nguồn duy nhất cho menu + host)
      tabs/<tab>.tsx         # mỗi tab chuyển xong một file (hoặc thư mục nếu > ~250 dòng)
```

Sửa ở nơi khác: `src/app.ts` (`serveStatic`), `public/app.ts` + `public/hub.ts` + `public/khung.ts` (chế độ nhúng), `test/build.test.mts`, `test/dashboard-routes.test.mts` (mới), `package.json` gốc (script `build:dashboard`).

---

### Task 1: Khung dự án + vỏ trống build được

**Files:**
- Create: `apps/dashboard/web/{package.json,tsconfig.json,vite.config.ts,components.json,index.html}`, `src/{main.tsx,App.tsx,index.css}`, `src/lib/{api.ts,utils.ts,types.ts}`, `src/components/ui/*` (sao từ `apps/kenh-chat/web/src/components/ui`: button, card, input, badge, alert, table, toast)
- Modify: `package.json` (gốc) thêm script `"build:dashboard": "npm --prefix apps/dashboard/web ci && npm --prefix apps/dashboard/web run build"` (KHÔNG thêm vào `build` mặc định, giống `build:web` của Kênh Chat)
- Output: `apps/dashboard/index.html`

**Interfaces:**
- Produces: `api<T = any>(method: "GET"|"POST"|"PATCH"|"DELETE", path: string, body?: unknown): Promise<T>` ném `Error` với `message` = `data.error || "HTTP <status>"` (đúng hành vi `api()` ở `public/app.ts`). `cn(...inputs: ClassValue[]): string`.

- [ ] **Step 1:** Sao `package.json`, `tsconfig.json`, `components.json`, `vite.config.ts` từ `apps/kenh-chat/web`. Sửa `vite.config.ts`: `rollupOptions.input = "index.html"`, `build.outDir = ".."` (tức `apps/dashboard/`), proxy `/api` → `http://127.0.0.1:8788` (cổng của ChannelCue; Kênh Chat dùng 8790). Giữ `viteSingleFile()`, `publicDir: false`, alias `@`.
- [ ] **Step 2:** Sao `index.css` của Kênh Chat (token màu, `@theme inline`); thêm font `Be Vietnam Pro` (+ `JetBrains Mono` cho `.mono`) như `public/index.html` đang tải. Màu dashboard cũ nằm ở `public/style.css` — chuyển các biến `:root` sang token shadcn, giữ màu thương hiệu xanh/tím hiện có; không thiết kế lại.
- [ ] **Step 3:** Viết `lib/api.ts` theo Interfaces; `main.tsx` + `App.tsx` chỉ render `<div>ChannelCue</div>`.
- [ ] **Step 4:** Chạy `npm --prefix apps/dashboard/web ci && npm --prefix apps/dashboard/web run build`. Expected: không lỗi TS; sinh `apps/dashboard/index.html` một tệp (kiểm: không có `<script src=` hay `<link rel="stylesheet" href=` trỏ ra ngoài, chỉ còn font Google).
- [ ] **Step 5: Commit** `feat(dashboard): khung Vite + React + Tailwind + shadcn cho dashboard chính`.

---

### Task 2: Server phục vụ vỏ mới ở `/`, giao diện cũ ở `/cu/`, chế độ nhúng

**Files:**
- Modify: `src/app.ts` — `serveStatic` (dòng ~892-925)
- Modify: `public/app.ts`, `public/hub.ts`, `public/khung.ts` — thêm chế độ nhúng
- Create: `test/dashboard-routes.test.mts`
- Modify: `test/build.test.mts` — kiểm `apps/dashboard/index.html` tồn tại và `public/index.html` vẫn đủ script (legacy còn dùng)

**Interfaces:**
- Consumes: `handleRequest(req, res)` đã export từ `src/app.ts`.
- Produces: quy ước nhúng — iframe `/cu/#<tab>`; legacy gọi `goto(tab)` ngay khi tải và khi `hashchange`. Thông điệp `window.postMessage` từ vỏ: `{ type: "compose" }` → legacy bấm `#btn-compose`; `{ type: "refresh" }` → bấm `#btn-refresh`. Chỉ nhận khi `event.origin === location.origin`.

- [ ] **Step 1: Viết test lỗi** `test/dashboard-routes.test.mts`: dựng `http.createServer(handleRequest)` cổng 0; assert `GET /` trả 200 và body chứa `id="root"` (vỏ React); `GET /cu/` trả 200 và body chứa `data-tab="overview"` (legacy `public/index.html`); `GET /app.js` vẫn 200 (legacy script nạp từ gốc); `GET /cu` 302 → `/cu/`. Nếu import `src/app.ts` có tác dụng phụ khi nạp (mở cổng, đọc DB), dùng cách `test/embedded-apps.test.mts` (fork tiến trình) thay vì import trực tiếp.
- [ ] **Step 2:** Chạy `npm test`. Expected: FAIL (`/` đang trả legacy; `/cu/` 404).
- [ ] **Step 3:** Trong `serveStatic`: `/` và `/index.html` → `apps/dashboard/index.html` nếu tệp tồn tại, nếu không thì rơi về `public/index.html` (an toàn khi build bị thiếu); `/cu` → 302 `/cu/`; `/cu/` → `public/index.html`. Mọi đường dẫn khác giữ nguyên.
- [ ] **Step 4:** Chế độ nhúng ở legacy: khi `window.self !== window.top` thêm `document.documentElement.classList.add("nhung-frame")` sớm nhất (ở `app.ts`), CSS trong `public/style.css`: `.nhung-frame .sidebar,.nhung-frame .topbar,.nhung-frame .kh-foot{display:none!important}` và `.nhung-frame .main{margin:0}`. Cuối `public/app.ts`: đọc `location.hash` → `goto(hash.slice(1))`, lắng `hashchange`, lắng `message` (theo Interfaces). `hub.ts`/`khung.ts` chỉ chỉnh nếu chúng giả định `#nav` hiển thị (đọc kỹ; không đổi hành vi ngoài chế độ nhúng).
- [ ] **Step 5:** Chạy `npm test`. Expected: PASS. Sau đó `npm run build && npm start`, mở `http://127.0.0.1:8788/cu/#calendar` bằng trình duyệt: chỉ thấy nội dung tab Lịch, không thấy sidebar.
- [ ] **Step 6: Commit** `feat(dashboard): / phục vụ vỏ React, /cu/ giữ giao diện cũ ở chế độ nhúng`.

---

### Task 3: Vỏ React đầy đủ — menu, topbar, trạng thái, tab legacy qua iframe

**Files:**
- Create: `src/app-context.tsx`, `src/hooks/use-app-state.ts`, `src/hooks/use-badges.ts`, `src/components/shell/{sidebar,topbar,status-line}.tsx`, `src/components/legacy-frame.tsx`, `src/tabs/registry.tsx`
- Modify: `src/App.tsx`, `src/lib/types.ts`

**Interfaces:**
- Produces:
  - `type TabDef = { id: string; icon: string; label: string; title: string; group: "main" | "system" | "advanced"; hidden?: boolean; component?: ComponentType; embedUrl?: string }`. Không `component` và không `embedUrl` = tab legacy (`/cu/#<id>`). `embedUrl` dành cho `kenh-chat` (`/kenh-chat/bang/#/hop-chat`) và `dung-video` (`/dung-video/`).
  - `TABS: TabDef[]` — thứ tự và nhóm đúng như `public/index.html` + `khung.ts` (xem Global Constraints); `title` lấy từ bảng `TITLES` ở `public/app.ts` (dòng ~60).
  - `useApp(): { state: AppState; packs: Packs; reload(): Promise<void>; connected: boolean }` — `AppState` kiểu hóa phản hồi `GET /api/state`; poll lại mỗi 4000 ms; đặt `connected=false` khi lỗi (hiện "Mất kết nối").
  - `useBadges(): Record<string, number>` — khóa theo `TabDef.id`; nguồn: `state` (accounts, ops, jobs), `/api/orchestrator/badges`, `/api/mk/badges`, `/api/inbox` (đếm tin/bình luận), `/api/duyet` (đếm chờ duyệt). Mỗi nguồn đọc đúng cách mà `renderBadges()` ở `app.ts`, `inbox.ts`, `orchestrator.ts`, `marketing.ts`, `hub.ts` đang tính.
  - `<LegacyFrame tab={id} />` — iframe `src` chỉ gán lần đầu tab được mở, giữ mount (ẩn bằng `hidden`) khi chuyển tab khác.
- Tab hiện tại lưu ở `location.hash` (`#overview`); không có hash hoặc hash sai → `overview`.
- Topbar: "＋ Tạo bài" → chuyển sang tab `calendar` (nếu chưa ở đó) rồi `postMessage({type:"compose"})` vào iframe; "↻ Làm mới" → `reload()` và `postMessage({type:"refresh"})` vào iframe đang mở; pill chế độ: `bridge.queued` → "bridge: N chờ extension" (cảnh báo) còn lại "local".

> **Đã chỉnh khi thực hiện (xem sổ ledger):** menu thật của dashboard cũ là 6 "khu" (hub) + hàng mục con + hàng "views" + công tắc chế độ chăm sóc (`public/hub.ts`), không phải menu phẳng. Vỏ mới dùng `nav.ts` (HUBS/TITLES sao từ `hub.ts`), khoá trang dạng `inbox:message`/`inbox:comment`; `registry.tsx` là `PAGES: Record<khoá, {component?, embed?}>`. Một iframe `/cu/` dùng chung cho mọi trang chưa chuyển (đổi hash); `kenh-chat`/`dung-video` là `EmbedFrame` riêng. Chỉ giao diện sáng. Chuyển xong trang nào thì thêm `component` vào `PAGES`; hub `duyet` ở Task 14 chỉ còn là trang `duyet` (care toggle và badge đã nằm ở vỏ).

- [ ] **Step 1:** Viết `types.ts`/`use-app-state.ts` theo phản hồi thật của `/api/state` và `/api/ops` (mở hai URL này để đọc, không đoán trường).
- [ ] **Step 2:** Viết `registry.tsx` với toàn bộ tab đều legacy (không `component`); sidebar + topbar + status-line dựng từ `TABS`, dùng token shadcn, huy hiệu từ `useBadges`.
- [ ] **Step 3:** Build (`npm --prefix apps/dashboard/web run build`), `npm start`, mở `http://127.0.0.1:8788/`. Expected: mọi mục menu mở đúng tab (giống cũ), Tổng quan hiện qua iframe, F5 giữ nguyên tab, tắt server → chấm đỏ "Mất kết nối".
- [ ] **Step 4:** Chạy `npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(dashboard): vỏ React với menu, huy hiệu, topbar; tab cũ chạy qua iframe`.

---

## Mẫu cho mỗi tab (Task 4–N)

Mỗi tab dưới đây theo CÙNG một chuỗi bước; kế hoạch chỉ ghi phần riêng.

- [ ] **S1:** Đọc kỹ tệp legacy: mọi nút, ô nhập, `setInterval`/`timer`, và mọi chỗ gọi chéo `window.__x.*` / `window.__app.*` (grep `__<tên>` trong `public/`). Liệt kê hành vi vào đầu commit message.
- [ ] **S2:** Viết `src/tabs/<tab>.tsx` (export `<Name>Tab`): tải dữ liệu bằng `api()` đúng các endpoint ghi ở từng task; dùng `useApp()` thay `state`; `toast`/`Dialog` shadcn thay `toast()`/`modal()`; mọi chuỗi từ API qua JSX (không `dangerouslySetInnerHTML`); timer dọn trong cleanup của `useEffect`. Gộp phần lặp trong CHÍNH tab này, không refactor ngoài tab.
- [ ] **S3:** Trong `tabs/registry.tsx` gán `component` cho tab (bỏ legacy).
- [ ] **S4:** `npm --prefix apps/dashboard/web run build`, `npm start`, mở tab trên trình duyệt thật; thử từng nút của bản cũ (so với `/cu/#<tab>`), với API lỗi và dữ liệu rỗng. Mở thêm tab khác rồi quay lại để kiểm timer và state.
- [ ] **S5:** `npm run typecheck && npm test` → PASS.
- [ ] **S6: Commit** `feat(dashboard): chuyển tab <tên> sang React` (kèm tệp `apps/dashboard/index.html` mới build).

Nếu tab dùng helper còn ở legacy (`avatar`, `shortPlatform`, `STATUS_TEXT`, `esc` trong `window.__app`), viết bản React trong `src/components/` ở tab đầu tiên cần nó và tái dùng ở các tab sau.

### Task 4: `engage` — Tương tác hàng loạt
Nguồn: `public/engage.ts` (113 dòng). API: `GET|POST /api/engage`, `POST|DELETE /api/engage/:id…`. Có timer làm mới danh sách job (dừng khi rời tab). Cần `avatar` (tài khoản Facebook). Lập sẵn `components/account-avatar.tsx`.

### Task 5: `inbox` — Tin nhắn / Bình luận
Nguồn: `public/inbox.ts` (94 dòng). Hai mục menu dùng chung tab `inbox` với `kind` = `message` | `comment`; tiêu đề "Tin nhắn của khách" / "Bình luận của khách". Trong registry cần hai `TabDef` trỏ chung component, khác tham số `kind` (thêm trường `props` vào `TabDef` nếu cần). API: `GET /api/inbox`, `PATCH|POST /api/inbox/:id…`, `POST /api/inbox/refresh/…`. Huy hiệu `badge-msg`, `badge-inbox` chuyển sang `useBadges`.

### Task 6: `agent` — Trợ lý AI tự vận hành
Nguồn: `public/agent.ts` (140 dòng). API: `GET|PATCH /api/agent`, `/api/agent/runs`, `/api/agent/tasks`, `GET /api/revidapi`. Có timer.

### Task 7: `campaigns` — Tự bình luận group
Nguồn: `public/campaigns.ts` (191 dòng). API: `/api/campaigns…`, `/api/campaign-prompt`, `/api/guard…`, `/api/studio`, `/api/media/upload`, `GET /api/accounts/…`. Lưu ý `window.__campaigns.openEditor` được `planner.ts` gọi → khi chuyển, tab `calendar`/`leads` còn legacy phải vẫn chạy: legacy `planner.ts` nạp trong iframe `/cu/` cũng nạp `campaigns.js` nên không vỡ; chỉ cần KHÔNG xóa `public/campaigns.ts` cho đến Task cuối.

### Task 8: `orchestrator` — Bảng điều phối
Nguồn: `public/orchestrator.ts` (203 dòng). API: `GET /api/orchestrator`, `/api/orchestrator/badges`, `/api/orchestrator/next`, `/api/tasks/stats`. Huy hiệu `badge-orchestrator` → `useBadges`.

### Task 9: `chamkhach` — Chăm khách
Nguồn: `public/chamkhach.ts` (481 dòng, nhiều form). API: `/api/outreach…` (settings, draft, preview, approve, send, skip), `GET /api/leads`, `GET /api/extension/status`. Tách thành `tabs/chamkhach/{index,settings,queue}.tsx` nếu > 250 dòng.

### Task 10: `javis` — Chatbot, Bộ não, Trợ lý AI đăng bài, Kỹ năng, Remarketing, Tích hợp
Nguồn: `public/javis.ts` (229 dòng, 6 tab: `jv-chatbot`, `jv-brain`, `jv-write`, `jv-skills`, `jv-rm`, `jv-hooks`). API: `/api/brain…`, `/api/chatbot/test`, `/api/hooks…`, `/api/remarketing/…`, `/api/studio…`, `PATCH /api/agent`, `GET /api/revidapi`. Một task nhưng tạo 6 tệp tab; commit mỗi tab nếu tách được, nếu không một commit gộp.

### Task 11: `lab` — Hồ sơ thương hiệu, Nghiên cứu, Video Lab
Nguồn: `public/lab.ts` (131 dòng, 3 tab: `lab-biz`, `lab-research`, `lab-video`). API: `/api/business`, `/api/research…`, `/api/lab/…`. Nhớ tên hiển thị đã đổi bởi `khung.ts`.

### Task 12: `marketing` — 5 tab (rotate, radar, leads, bump, groups)
Nguồn: `public/marketing.ts` (627 dòng). API: `/api/mk/*` (approvals, badges, bumps, groupscans, leads, radars, rotations), `/api/extension/run`, `/api/media/upload`, `GET /api/accounts/…`, `GET /api/revidapi`. Mỗi tab một tệp; dùng chung `components/` cho phần lặp (danh sách tài khoản, form lịch). Huy hiệu `mk-*` → `useBadges`.

### Task 13: `planner` — Lịch đăng, Bài trong group, Săn khách (+ composer "Tạo bài")
Nguồn: `public/planner.ts` (992 dòng, lớn nhất). Tab: `calendar`, `groupfeed`, `leads`. API: `/api/posts…`, `/api/campaigns…`, `/api/leads…`, `/api/lead-scans`, `/api/login-sessions…`, `/api/extension/status`, `GET /api/accounts…`. Chia nhỏ: composer (modal tạo/sửa bài) là `components/composer/*`, nút topbar "＋ Tạo bài" chuyển từ `postMessage` sang mở composer React trực tiếp. Ba tab commit riêng.

### Task 14: `hub` — Chờ duyệt
Nguồn: `public/hub.ts` (224 dòng). API: `GET /api/duyet`, `POST /api/duyet/:id/{ok,bo}`, `GET|POST /api/cham-soc`. Nút menu "Chờ duyệt" ẩn khi không có mục chờ (`hidden` theo `useBadges`), poll 30 giây. Có khối "chế độ chăm sóc" (`paintCare`) — chuyển cả khối.

### Task 15: Tab trong `app.ts` — Tổng quan, Tài khoản, Tính năng, Hàng đợi, Nhật ký, Cài đặt
Nguồn: `public/app.ts` (868 dòng). Commit riêng từng tab, theo thứ tự: `logs`, `jobs`, `settings` (khóa API key: ô `password`, trạng thái từ `GET /api/revidapi`), `accounts` (thêm/import hàng loạt/kiểm tra rủi ro: `/api/accounts…`, `/api/accounts/bulk`, `/api/accounts/risk`), `ops` (ẩn trong menu nhưng vẫn có thể mở bằng liên kết; `POST /api/run`), `overview` (cuối: dùng dữ liệu của các tab trên; các liên kết `data-goto` thành đổi hash).

### Task 16: Dọn dẹp — gỡ giao diện cũ
**Files:** Delete `public/*.ts`, `public/style.css`, `public/index.html`, `tsconfig.browser.json`; Modify `src/app.ts` (`serveStatic` bỏ `/cu/`, `CLIENT_DIR`, nhánh `.js/.map`; giữ `favicon.ico` và `/extension.zip`), `package.json` (bỏ `tsc -p tsconfig.browser.json` khỏi `build`), `test/build.test.mts` (bỏ test script của `public/index.html`, giữ kiểm widget), `test/dashboard-routes.test.mts` (bỏ ca `/cu/`).
- [ ] **Step 1:** Trước khi xóa: `grep -rn "window.__\|/cu/" apps/dashboard/web/src` → phải rỗng; mở lần lượt MỌI tab ở `/` để xác nhận không còn `LegacyFrame` (registry không còn mục không có `component`/`embedUrl`).
- [ ] **Step 2:** Xóa tệp, sửa các file trên, `npm run typecheck && npm run build && npm test` → PASS; `npm start`, mở lại các tab chính.
- [ ] **Step 3: Commit** `refactor(dashboard): gỡ giao diện cũ public/*.ts sau khi chuyển hết tab sang React`.

---

## Self-review

- **Phủ spec:** vỏ + iframe song song (Task 1-3), thứ tự nhỏ→lớn (Task 4-15), mỗi tab một commit + mở thử (mẫu), dọn dẹp + sửa `test/build`, `src/app.ts` (Task 16). `src/gop.ts` KHÔNG cần sửa: tệp dashboard do chính server `src/app.ts` phục vụ, không phải app gộp như Kênh Chat/Dựng video — đã chỉnh so với spec (spec ghi "sửa `src/gop.ts`").
- **Lệch spec:** spec nói giao diện cũ "nguyên văn"; kế hoạch thêm chế độ nhúng nhỏ (ẩn sidebar/topbar, đọc hash, nhận `postMessage`) vì không thể nhúng iframe mà không ẩn khung cũ. Không đổi hành vi tab.
- **Nhất quán kiểu:** `api`, `useApp`, `useBadges`, `TabDef`, `LegacyFrame` đặt ở Task 1/3 và chỉ được gọi bằng đúng tên đó ở các task sau.
- **Tỉ lệ:** tab 4–15 cố ý chỉ ghi phần riêng (nguồn, API, điểm cần chú ý); thân mã lấy từ bản cũ khi thực hiện, kế hoạch không chép lại.
