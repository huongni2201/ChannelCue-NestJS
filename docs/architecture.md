# Kiến trúc ChannelCue

Một repo, một `package.json`. Ba thư mục cấp một, mỗi thư mục có một vai trò:

| Thư mục | Vai trò | Biên dịch / build |
|---|---|---|
| `backend/` | Máy chủ Node.js 26 (TypeScript, NestJS cho chat-hub và video-studio) | `npm run build` → `dist/backend` (một `tsconfig.json`; widget của chat-hub có `tsconfig.widget.json` riêng vì chạy trên trình duyệt) |
| `frontend/` | Giao diện web (Vite + React 19 + Tailwind) và extension Chrome | `npm run build:frontend` → `frontend/build/*` (đã commit); `npm run build:extension` |
| `shared/` | Mã thuần dùng cả hai phía (hiện chỉ `nav.ts`) | Được hai bên import trực tiếp |

Quy tắc phụ thuộc (đừng phá): `frontend` và `backend` **không import mã của nhau**. Backend chỉ *đọc* `frontend/build` và `frontend/assets`; hai phía chỉ nói chuyện qua HTTP. Mã dùng chung phải nằm trong `shared/` và không có phụ thuộc runtime (không React, không Node API).

## Backend

```
backend/
  server.ts          HTTP server cổng 8788: chuyển /chat-hub, /video-studio, /webhook… cho app con, còn lại cho router Social
  src/               Social (lõi): http/ (router, routes/), accounts/, platforms/ (ops), social/, queue/, ai/, analytics/, core/
  chat-hub/          Kênh Chat: channels/ (Zalo, Facebook, Telegram, Web), domain/ (hộp thư, bot, ERP), http/ (controllers Nest)
  video-studio/      Dựng video: controller + service + Remotion (src/)
  migrations/        SQL, tự chạy khi khởi động
  ops/               manifest thao tác theo nền tảng (JSON)
```

- Một tiến trình, một cổng, một `tsconfig.json`, một `dist/backend`. Chat-hub và video-studio là hai module được `backend/src/embedded-apps.ts` nạp vào cùng tiến trình và chuyển request tới (không tự mở cổng). Chúng giữ đuôi `.mts`; đường dẫn gốc lấy từ `core/store.ts`, log đi qua `core/logger.ts` với scope `chat-hub:…` / `video-studio:…`.
- `ROOT`, `BACKEND_DIR`, `FRONTEND_BUILD`, `FRONTEND_ASSETS` ở `backend/src/core/store.ts` là nơi duy nhất tính đường dẫn gốc; đừng ghép `"apps"`/`"src"` bằng tay.
- **Bảo mật**: không có đăng nhập. Từ Internet (qua tunnel) chỉ webhook và widget của chat-hub được trả lời (`OPEN_PATH`, `denyForwardedRequest`); mọi thứ khác 404/403. Giữ nguyên ranh giới này khi thêm route.

### Thêm tính năng ở backend

| Việc | Làm ở đâu |
|---|---|
| Route API Social mới | `backend/src/http/routes/<tên>.ts` gọi `route(method, regex, handler)`, thêm một dòng import vào `routes/index.ts`. Route trùng bị chặn lúc nạp. |
| Thao tác (op) cho một nền tảng | Thêm object vào mảng `ops` trong `backend/ops/<nền tảng>.json` (không cần code). |
| Kênh chat mới | Cài đặt `Channel` (`chat-hub/channels/channel.mts`), `register()` ở `bootstrap.mts`. |
| Endpoint của chat-hub | Controller trong `chat-hub/http/controllers/`, thêm vào `app.module.mts`. Route cần gọi từ Internet phải khớp `OPEN_PATH` (`nest/support.mts`). |
| Bảng/cột mới | File SQL mới `backend/migrations/NNN-ten.sql`. |

## Frontend

```
frontend/
  index.html                               MỘT trang vào cho cả dashboard lẫn Dựng video
  vite.config.ts                           một lần build → build/index.html (JS + CSS nhúng sẵn)
  src/
    App.tsx, components/                   dashboard: vỏ, thanh bên, ô UI (shadcn)
    tabs/                                  mỗi tab một thư mục/tệp; tabs/registry.tsx là bảng đăng ký
    tabs/chat-hub/                         trang Kênh Chat: api.ts (HTTP), context.tsx (trạng thái), mỗi trang một tệp
    studio/                                tab Dựng video (StudioPage, giữ mounted khi đổi tab; CSS riêng style.css); storyboard.ts là luật thuần có test
    studio/create/                         trang "Tạo video": use-*.ts (state + hành động theo nhóm) và mỗi vùng giao diện một component
    lib/http.ts                            MỘT client HTTP dùng chung (createHttp), api.ts là client Social
  build/                                   đầu ra đã commit — không sửa tay
  extension/                               extension Chrome (TypeScript)
```

- **Một client HTTP**: mọi lời gọi qua `lib/http.ts` (`createHttp`). Mỗi backend khai tên trường báo lỗi (`error` cho Social, `loi` cho Kênh Chat/Dựng video); lỗi luôn là `ApiError(message, status)`. Đừng gọi `axios`/`fetch` trực tiếp trong tab.
- Trang Kênh Chat trong dashboard tách *gọi API* (`api.ts`), *trạng thái* (`context.tsx`), *hiển thị* (các trang). Muốn thêm trang: tạo tệp trang, rồi thêm vào `shared/nav.ts` + `tabs/registry.tsx`.

### Thêm một tab vào dashboard

1. `shared/nav.ts`: thêm `t(key, nhãn, slug)` vào hub (và `TITLES` nếu cần tiêu đề dài). URL là `/<hub>/<slug>`.
2. `frontend/src/tabs/registry.tsx`: thêm `key: { component: MyTab }` vào `PAGES`.
3. `npm test` (`dashboard-nav.test.mts` bắt khoá nav thiếu trang; `dashboard-routes.test.mts` kiểm URL không trùng).

## Kiểm tra và test

- `npm run typecheck` kiểm kiểu chặt các mô-đun lõi, `chat-hub/lib/http.mts` và video-studio (`tsconfig.check.json`) cùng widget; `build:frontend` kiểm kiểu frontend.
- `npm test` = typecheck + build + build:web + toàn bộ `test/*.test.mts` (cần PostgreSQL: `docker compose up -d --wait postgres`; không có DB thì các test DB lỗi kết nối).
- Test nằm chung ở `test/`, đặt tên theo khu vực (`chat-hub-*`, `dashboard-*`, `video-studio-*`, `analytics-*`…). Mã thuần của frontend (không React, không alias `@/`, import có đuôi `.ts`) test được trực tiếp, xem `studio-storyboard.test.mts`.

## Nợ kỹ thuật đã biết (ưu tiên giảm dần)

1. `backend/src/social/browser.ts` đang `@ts-nocheck` (gần 50 chỗ DOM/`any` trong `page.evaluate`). `tsconfig.check.json` tắt `noImplicitAny` và `useUnknownInCatchVariables` cho phần lõi cũ; bật lại từng tệp khi gõ kiểu xong.
2. Trang "Tạo video" đã tách (`studio/create-video.tsx` 42 dòng; `create/` gồm 8 hook và 11 component). `step-source.tsx` có 142 dòng, `use-product-generation.ts` có 60 dòng. Các luồng tạo storyboard, viết kịch bản, tạo ảnh và video cho bảng đã tách thành workflow thuần với dependency được tiêm qua tham số trong `create/storyboard-workflow.ts` và `create/generation-workflows.ts`, có test `test/studio-storyboard-workflow.test.mts` và `test/studio-generation-workflows.test.mts`. Các hook chỉ nối state. Luồng video dài cũng đã tách theo mẫu này sang `create/long-workflow.ts`, với `use-long-pipeline.ts` nối state. Test `studio-create-render.test.mts` giữ nguyên HTML 14 tình huống và các hành động sửa bản nháp: chạy lại sau mỗi lần sửa; chỉ cập nhật snapshot (`UPDATE_SNAPSHOT=1`) khi cố ý đổi giao diện.
3. Nguồn sự thật của tab nằm ở ba chỗ (`shared/nav.ts`, `TITLES`, `tabs/registry.tsx`) và được test đối chiếu; có thể gộp thành một bảng khai báo.
4. Hai bộ ô UI: `components/ui` (dashboard) và `studio/components/ui.tsx` + `studio/style.css` (Dựng video; style.css toàn là class riêng, không reset toàn cục). Chuyển studio sang `components/ui` khi viết lại bằng Tailwind.
5. Tên trường dữ liệu của chat-hub/ERP bằng tiếng Việt (`khach`, `nhan_vien`, `loi`…) — là hợp đồng API, xem `backend/chat-hub/GLOSSARY.md`; đổi tên cần migration.
