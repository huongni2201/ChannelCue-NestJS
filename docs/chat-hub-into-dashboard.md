# Gộp UI Kênh Chat (chat-hub) vào dashboard React

Mục tiêu: tab "Zalo · Telegram" không dùng iframe nữa; mỗi trang chat-hub thành một view React trong dashboard. Backend chat-hub giữ nguyên.

## Giữ nguyên

- Backend `apps/chat-hub` và proxy `/chat-hub/...` trong `src/embedded-apps.ts`. Dashboard gọi `/chat-hub/api/...`.
- Route công khai: `/webhook/`, `/board/`, `web-widget.js`, `zalo_verifier`. Không đụng.
- Trang `/chat-hub/admin` vẫn chạy (đăng nhập, nhân viên dùng riêng) cho tới khi gộp xong.

## So sánh

Trùng (dashboard đã có, dùng bản dashboard): `Button`, `Card`, `Badge`, `Alert`, `Input`/`Textarea`/`Select`/`Checkbox`/`Field`, `Table`, `toast`/`Toaster`, `cn`. API giống hệt; khác vài class Tailwind (bo góc, padding) — chấp nhận giao diện dashboard.

Khác:

| Chat-hub | Dashboard | Cách xử lý |
|---|---|---|
| `api/client.ts`: axios, lỗi ở `loi`, baseURL đoán từ `location.pathname` | `lib/api.ts`: lỗi ở `error` | Client riêng trong `tabs/chat-hub/context.tsx`, baseURL cố định `/chat-hub` |
| `setSessionExpiredHandler` → màn login riêng | Không có login riêng | Cookie `phien` cùng origin nên dùng chung. 401 → báo "cần đăng nhập" + link `/chat-hub/admin` |
| `embeddedPage` (`?embed=inbox`) | Iframe `EmbedFrame` | Bỏ dần; mỗi trang thành view trong `nav.ts` |
| `useAppController`: poll status 5s, draft cấu hình, chuông, điều hướng | Mỗi tab tự tải | `ChatHubProvider` gọn: status + draft + save. Thêm poll/tick khi chuyển Hộp thư |
| `ChannelStatusBadge`, màu kênh `--oa --tg --web` | Thiếu | Badge nằm trong `tabs/chat-hub/context.tsx`; thêm biến màu vào `index.css` |
| Vai `nv` (nhân viên) ẩn trang chủ shop | Dashboard là của chủ | Trang chủ-only trả `null` khi `vai === "nv"` (draft rỗng) |

## Cấu trúc

`apps/dashboard/web/src/tabs/chat-hub/`: `context.tsx` (API + provider), `types.ts`, `draft.ts` (chép từ chat-hub), một thư mục/tệp cho mỗi trang. Key trang: `chat-hub:<trang>`, là view của tab "Zalo · Telegram" trong `nav.ts`, đăng ký trong `tabs/registry.tsx`.

## Các bước

1. **Kết nối kênh** (`pages/connections`) → `chat-hub:connections`. ✅ xong.
2. **Cách trả lời**, **Thử bot**, **Tài liệu**, **Bot tự học** → `chat-hub:reply-settings`, `chat-hub:documents`, `chat-hub:learning`, `chat-hub:bot-tester`. ✅ xong.
3. **Khách hàng**, **Thẻ & câu mẫu**, **Nhân viên** → `chat-hub:customers`, `chat-hub:tags-templates`, `chat-hub:staff`. ✅ xong. "Mở hội thoại" từ Khách hàng tạm chỉ chuyển sang tab Hộp chat (chưa chọn sẵn cuộc) tới bước 4.
4. **Hộp thư** → key `chat-hub` (component `tabs/chat-hub/inbox/`). ✅ xong. `ChatHubProvider poll` poll status 5s + `tick` + chuông; cuộc chat đang chọn nằm trong store module-level nên "Mở hội thoại" từ Khách hàng chọn sẵn đúng cuộc. Đã bỏ `KENH_CHAT` iframe.
5. Dọn. ✅ xong. Đã bỏ `embeddedPage` (`?embed=`) trong chat-hub web, build lại `admin.html`, sửa test embed. **Giữ** `apps/chat-hub/web` và `/chat-hub/admin`: nhân viên (`vai === "nv"`) đăng nhập và làm việc ở đó, chưa vào dashboard. Muốn bỏ hẳn chat-hub/web thì phải chuyển màn đăng nhập + quyền nhân viên sang dashboard trước (việc riêng).

Mỗi bước: build dashboard (`npm --prefix apps/dashboard/web run build`), chạy `test/dashboard-routes.test.mts`, thử tab trong trình duyệt.

Video-studio: chưa làm (còn UI cũ `web/studio.js` song song `ui/src`).

## Bước 6 — một project, không đăng nhập, không phân vai ✅

- `apps/chat-hub/web` đã xoá. `apps/dashboard/web` là project web duy nhất, build ra hai tệp từ cùng mã nguồn: `index.html` (dashboard) và `apps/chat-hub/admin.html` (`--mode staff`, vào `src/staff/`). `/chat-hub/admin` vẫn mở được cho ai muốn trang Kênh Chat riêng.
- Bỏ đăng nhập, mật khẩu, vai chủ/nhân viên: backend chat-hub không còn `auth.controller`, `SessionStore`, `LoginThrottle`, `AccessGuard`, `lib/password`; mọi request không qua đường hầm là chủ máy (`GatewayMiddleware`). Trang Nhân viên chỉ còn là danh sách người phụ trách để giao cuộc chat.
- **An toàn**: vẫn chặn Internet. Qua đường hầm Cloudflare chỉ webhook và widget (`OPEN_PATH`) được trả lời, mọi `/api/*` và trang quản trị trả 404 (có test). Nếu chat-hub chạy riêng với `HOST=0.0.0.0` thì ai trong mạng LAN cũng vào được, không còn mật khẩu chặn.
- Chưa dọn: `domain/permissions.mts` (phân quyền theo bộ phận cho bảng quản lý `/board`) và `passwordHash` cũ còn trong `cau-hinh.json` (không dùng nữa).

## Bước 7 — gộp luôn giao diện Dựng video ✅

- `apps/video-studio/ui` chuyển vào `apps/dashboard/web/src/studio/` (entry `studio.html`, `npm run build -- --mode studio` ghi ra `apps/video-studio/web/studio.*`). Giữ nguyên CSS riêng của nó, chưa viết lại bằng Tailwind.
- Web giờ chỉ còn **một** project: `apps/dashboard/web` (3 bản build: dashboard, Kênh Chat, Dựng video). `npm --prefix apps/dashboard/web run dev:studio` để chạy riêng giao diện Dựng video (cổng 5174).
- `apps/video-studio/web/studio.js` là tệp build (đã commit), không phải mã cũ chạy song song.
- Chưa gộp: tab Dựng video vẫn là iframe `/video-studio/`; các gói npm backend (`apps/chat-hub`, `apps/video-studio`, `apps/extension`) vẫn có `package.json` và `package-lock.json` riêng.

## Bước 8 — một project (một package.json), tách backend và frontend ✅

Bố cục mới (README mục 1 có cây đầy đủ):

- `backend/`: `server.ts`, `src/` (Social), `chat-hub/`, `video-studio/`, `migrations/`, `ops/`. Dữ liệu chạy của chat-hub nằm ở `backend/chat-hub/data` (gitignore).
- `frontend/`: `src/` (dashboard + `staff/` + `studio/`), `build/` (đầu ra đã commit: `index.html`, `admin.html`, `studio.*`), `assets/`, `extension/`. Backend chỉ đọc `frontend/build` và `frontend/assets`.
- `shared/nav.ts`: bảng route dashboard, cả `backend/src/http/static.ts` và frontend cùng import.
- Gốc repo: một `package.json`, một `package-lock.json`, không còn workspaces. Lệnh chính: `npm run build` (backend), `npm run build:frontend`, `npm run build:extension`, `npm run build:web` (hai cái sau), `npm start`.
- Đường dẫn backend: `ROOT` vẫn là thư mục gốc repo; thêm `BACKEND_DIR`, `FRONTEND_BUILD`, `FRONTEND_ASSETS` trong `backend/src/core/store.ts`. Mã biên dịch của backend nằm ở `dist/backend/...`, chat-hub và video-studio build vào `backend/<tên>/dist`.
- Hợp nhất phiên bản: `playwright-core` lấy `^1.56.1` của gốc (chat-hub trước đây ghim `1.55.0`).
