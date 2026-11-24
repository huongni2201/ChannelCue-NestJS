# Chuyển dashboard chính sang Vite + React + Tailwind + shadcn/ui

Ngày: 2026-11-24 · Trạng thái: chờ duyệt

## Ý định

Dashboard chính (`public/`: `index.html`, `style.css`, 13 file `*.ts`, ~4300 dòng) là TS thuần, vẽ bằng `innerHTML`, dùng biến toàn cục `window.__x`. Khó sửa, khó tái dùng. Người dùng muốn nó cùng stack với giao diện Kênh Chat (`apps/kenh-chat/web`: Vite + React 19 + Tailwind 4 + shadcn/ui) và code gọn hơn.

Người dùng đã chọn: **Vite + React** (không Next.js), chuyển **từng tab**.

## Mục tiêu

- Mọi tab của dashboard chạy bằng React + shadcn/ui, cùng giao diện và hành vi như hôm nay.
- Bỏ `innerHTML`, `window.__*`, script tag toàn cục. State và `api` dùng chung qua context/hook.
- Cả quá trình chuyển, app luôn chạy được: mỗi bước một tab, mỗi bước một commit.
- Cuối cùng xoá `public/*.ts`, `public/style.css`, `tsconfig.browser.json` (phần `public`).

## Không làm

- Không đổi API server (`/api/*`), không đổi luồng bộ cài/cấp phép.
- Không thiết kế lại giao diện (đổi bố cục chỉ khi shadcn buộc phải thế).
- Không đụng iframe Kênh Chat, Dựng video, và Kênh Chat web (đã xong).
- Không dùng Next.js.

## Phản mục tiêu (coi là hỏng dù build qua)

- Tab mất chức năng hoặc đổi hành vi so với bản cũ.
- Khách phải tự build FE khi cài (phải giữ "bộ cài không build giao diện").
- Dashboard hỏng giữa chừng vì chuyển dở.

## Ràng buộc

- Server `src/app.ts` (`serveStatic`) phục vụ `public/` + `dist/client` (`.js`/`.map`). `/` → `index.html`.
- `test/build.test.mts` kiểm `public/index.html` có đủ script trong `dist/client`. Phải sửa theo khi đổi.
- `src/gop.ts` liệt kê tệp gói theo app; thêm bản build mới vào đúng chỗ.
- Mẫu có sẵn: `apps/kenh-chat/web` build ra **một tệp HTML** đã commit (`vite-plugin-singlefile`), server đọc thẳng.

## Các cách đã cân nhắc

1. **Từng tab, chạy song song (đã chọn).** Vỏ React mới, tab chưa chuyển vẫn chạy bằng giao diện cũ. Không bao giờ hỏng giữa chừng. Tạm thời có hai bộ giao diện.
2. **Viết lại một lần.** Gọn khi xong nhưng thay đổi quá lớn, khó kiểm, dễ sót hành vi.

Cách làm cho "chạy song song": giao diện cũ giữ **nguyên văn** ở `/cu/` (di chuyển `public/index.html` + script cũ, không sửa). Vỏ React ở `/` hiển thị tab đã chuyển bằng React, tab chưa chuyển bằng `<iframe src="/cu/#tab">`. Cách này lặp lại đúng mẫu iframe mà Kênh Chat và Dựng video đang dùng, nên không phải gỡ rối biến toàn cục của code cũ. Đã loại cách "trộn script cũ vào cùng trang với React" vì `app.ts` giả định các id như `#nav`, `#page-title`, `#toasts` và gọi `window.__x.onTab` chéo nhau.

## Thiết kế

**Vị trí:** `apps/dashboard/web/` (Vite + React 19 + Tailwind 4 + shadcn/ui), build ra **một tệp** `apps/dashboard/index.html` (đã commit), giống Kênh Chat. Server phục vụ tệp này ở `/`.

**Vỏ (shell):** sidebar (nhóm menu như `index.html` hiện tại, huy hiệu đếm), topbar (tiêu đề, "Tạo bài", "Làm mới", pill chế độ), dòng trạng thái server. Một bảng đăng ký `tabs` mô tả từng tab: `id`, nhãn, nhóm, `component` (React) hoặc `legacy: true`.

**Dùng chung:** `lib/api.ts` (thay `api()`), `AppContext` (thay `state`, `loadAll`), `toast`/`modal` dùng shadcn (`Toaster`, `Dialog`), `lib/types.ts` cho dữ liệu `/api/state`.

**Thứ tự chuyển (nhỏ → lớn):** `engage`, `inbox`, `agent`, `campaigns`, `orchestrator`, `chamkhach`, `javis` (chatbot/brain/write/skills/remarketing/webhook), `lab`, `marketing` (5 tab), `planner` (lịch, bài trong group, duyệt), rồi các tab trong `app.ts` (tổng quan, tài khoản, tính năng, hàng đợi, nhật ký, cài đặt) và `hub`/`khung`.

**Mỗi tab xong khi:** cùng chức năng với bản cũ, đã mở thử trên trình duyệt, đổi `legacy: true` thành component, `typecheck` + test qua, một commit.

**Kết thúc:** khi hết tab `legacy`, xoá `/cu/`, `public/*.ts`, `style.css`, sửa `test/build.test.mts`, `serveStatic`. (`src/gop.ts` không cần sửa: dashboard do `src/app.ts` phục vụ trực tiếp.)

## Do người thực hiện quyết (đã ghi nhận là lựa chọn của tôi)

- Tên thư mục `apps/dashboard/web` và đường dẫn `/cu/` (đổi được).
- Gom `npm run build` để chạy build web dashboard, hoặc commit tệp build như Kênh Chat. Đề xuất: commit tệp build, đúng mẫu hiện có.
- Dùng lại `components/ui` của Kênh Chat bằng cách sao chép; chưa tách gói chung (làm khi có tab thứ hai cần sửa component).
- "Tối ưu code" = bỏ `innerHTML`/biến toàn cục, gộp phần lặp ở từng tab khi chuyển; không refactor ngoài tab đang chuyển.

## Rủi ro

- Hành vi ẩn của tab cũ (phím tắt, tự làm mới, `window.__x.onTab` gọi chéo) có thể sót. Giảm bằng cách đọc tab cũ kỹ trước khi viết lại, và mở thử từng tab.
- Trong giai đoạn chuyển, tab cũ trong iframe có state riêng, huy hiệu đếm của sidebar mới lấy từ `/api/state`, có thể lệch tạm thời với bản trong iframe.
