# Kiến trúc ChannelCue

Một repo, một `package.json`. Ba thư mục cấp một, mỗi thư mục có một vai trò:

| Thư mục | Vai trò | Biên dịch / build |
|---|---|---|
| `backend/` | Máy chủ Node.js 26 (một ứng dụng NestJS, ba module nghiệp vụ) | `npm run build` → `dist/backend` (một `tsconfig.json`; widget của chat-hub có `tsconfig.widget.json` riêng vì chạy trên trình duyệt) |
| `frontend/` | Giao diện web (Vite + React 19 + Tailwind) và extension Chrome | `npm run build:frontend` → `frontend/build/*` (đã commit); `npm run build:extension` |
| `shared/` | Mã thuần dùng cả hai phía (hiện chỉ `nav.ts`) | Được hai bên import trực tiếp |

Quy tắc phụ thuộc (đừng phá): `frontend` và `backend` **không import mã của nhau**. Backend chỉ *đọc* `frontend/build` và `frontend/assets`; hai phía chỉ nói chuyện qua HTTP. Mã dùng chung phải nằm trong `shared/` và không có phụ thuộc runtime (không React, không Node API).

## Backend

```
backend/
  server.ts          Khởi tạo DB, tạo NestJS (một NestFactory.create), mở listener duy nhất cổng 8788, gọi AppLifecycle.startAll/stopAll
  app.module.ts      Nối các module và dependency (cầu AI cho Video Studio); SocialModule đứng cuối vì giữ route bắt mọi đường dẫn còn lại
  modules/
    social/          API Social: http/ (router, routes/), accounts/, platforms/ (ops), social/, queue/, ai/, analytics/, social.module.ts
    chat-hub/        Kênh Chat: channels/ (Zalo, Facebook, Telegram, Web), domain/ (hộp thư, bot, ERP), http/ (controllers Nest), chat-hub.module.mts
    video-studio/    Dựng video: controller + service + Remotion (src/), video-studio.module.mts
  infrastructure/    runtime (PORT), store/SQLite/db/migrate, logger, AppLifecycle (khởi động/tắt module), trang 503 "chưa sẵn sàng"
  migrations/        SQL, tự chạy khi khởi động
  ops/               manifest thao tác theo nền tảng (JSON)
```

- Một tiến trình, một cổng, một `tsconfig.json`, một `dist/backend`. Mỗi module sở hữu controller, workflow và dữ liệu của nó; `AppModule` nối dependency. Chat Hub và Video Studio giữ đuôi `.mts`; đường dẫn gốc lấy từ `infrastructure/store.ts`, log đi qua `infrastructure/logger.ts` với scope `chat-hub:…` / `video-studio:…`.
- **Vòng đời**: `server.ts` chạy migration → tạo app → mở cổng → `AppLifecycle.startAll()` (Social boot trước, lỗi thì dừng cả app; Chat Hub và Video Studio khởi động song song, lỗi chỉ hiện ở `/api/health` → `apps.<module>.ok=false`, route của module đó trả 503 cho tới khi sẵn sàng). Tắt: `stopAll()` (module nghiệp vụ trước, Social sau), `app.close()`, rồi đóng DB.
- Queue Social (`queue/`) và hàng đợi render của Video Studio (`service.mts`) giữ cơ chế riêng vì yêu cầu lưu trữ và chạy đồng thời khác nhau.
- `ROOT`, `BACKEND_DIR`, `FRONTEND_BUILD`, `FRONTEND_ASSETS` ở `backend/infrastructure/store.ts` là nơi duy nhất tính đường dẫn gốc; đừng ghép `"modules"`/`"src"` bằng tay. Cổng lấy từ `infrastructure/runtime.ts`.
- **Bảo mật**: không có đăng nhập. Từ Internet (qua tunnel) chỉ webhook, `/board`, tệp xác minh Zalo và `/chat-hub/…` được qua cổng chung (`denyForwardedRequest`); trong `/chat-hub/…` chỉ `OPEN_PATH` (webhook, `/web/…`) được trả lời, mọi thứ khác 404; Video Studio và API Social không mở ra Internet. Giữ nguyên ranh giới này khi thêm route.

### Route theo module

Tất cả đi qua một listener. Controller đăng ký theo thứ tự import trong `AppModule`: Chat Hub, Video Studio, rồi Social (route bắt mọi đường dẫn còn lại).

| Module | URL | Middleware / lỗi / fallback |
|---|---|---|
| Chat Hub | `/chat-hub/…` (API, `/web/…` widget, `/save-page`, `/pages/…`, `/board`); công khai ở gốc: `/webhook/…`, `/board`, `/web-widget.js`, `/zalo_verifier…` | `GatewayMiddleware` (CORS dashboard, tệp xác minh Zalo, chặn tunnel, 503 khi chưa sẵn sàng) chỉ cho route của module; lỗi `{ loi }` qua `ErrorsFilter` đặt trên từng controller; fallback 404 cho `/chat-hub/…` (JSON ở `/api/`, trống nơi khác) và cho `/webhook/…`, `/web-widget.js`; body đọc thô trong handler (chữ ký webhook) |
| Video Studio | `/video-studio/…` (`machine`, `search`, `results`, `jobs/:id`, `create/…`, `files/:name`) | `GatewayMiddleware` riêng (Host local, CORS local, origin của chính trang); lỗi `{ loi }`; fallback 404 `{ loi: 'Không có' }`; upload đọc stream thô |
| Social | `/api/health`, `/api/state`, `/api/runs`, còn lại router Social (`handleRequest`: API, media, dashboard SPA, 404) | Guard toàn cục trong `server.ts` (`denyForwardedRequest`, Host/Origin, CORS) chạy trước mọi module |

### Thêm tính năng ở backend

| Việc | Làm ở đâu |
|---|---|
| Route API Social mới | `backend/modules/social/http/routes/<tên>.ts` gọi `route(method, regex, handler)`, thêm một dòng import vào `routes/index.ts`. Route trùng bị chặn lúc nạp. |
| Thao tác (op) cho một nền tảng | Thêm object vào mảng `ops` trong `backend/ops/<nền tảng>.json` (không cần code). |
| Kênh chat mới | Cài đặt `Channel` (`modules/chat-hub/channels/channel.mts`), `register()` ở `bootstrap.mts`. |
| Endpoint của chat-hub | Controller (`@ChatHubController()`) trong `modules/chat-hub/http/controllers/`, thêm vào `CONTROLLERS` ở `chat-hub.module.mts` (trước các controller fallback). Route cần gọi từ Internet phải khớp `OPEN_PATH` (`http/nest/support.mts`). |
| Endpoint của video-studio | Method trong `modules/video-studio/controller.mts` (`@Dung()`), đứng trước `notFound`. |
| Module nghiệp vụ mới | Tạo `modules/<tên>/<tên>.module.ts`, đăng ký `lifecycle.register(...)` nếu cần nền chạy, thêm vào `imports` của `app.module.ts` trước `SocialModule`. |
| Bảng/cột mới | File SQL mới `backend/migrations/NNN-ten.sql`. |

## Frontend

```
frontend/
  index.html                               MỘT trang vào cho cả dashboard lẫn Dựng video
  vite.config.ts                           một lần build → build/index.html (JS + CSS nhúng sẵn)
  src/
    main.tsx, index.css                    điểm vào và CSS toàn cục
    app/                                   lắp dashboard: app.tsx, layout/ (sidebar, topbar), routing/ (registry.tsx = bảng đăng ký trang, page-host.tsx)
    dashboard/                             hạ tầng dùng chung của dashboard: app-context, api.ts (client Social), navigation, types, badge/care, tài khoản
    features/<nhóm>/                       mỗi nghiệp vụ một thư mục (UI, hook, state, API): agent, analytics, approvals, campaigns, chat-hub, customer-care,
                                           engage, javis, lab, marketing, orchestrator, planner, social-inbox, system, video-studio
    features/chat-hub/                     trang Kênh Chat: api.ts (HTTP), context.tsx (trạng thái), mỗi trang một tệp
    features/planner/open-composer.ts      giao diện mở composer (Javis, Lab, shell gọi qua đây)
    features/video-studio/                 tab Dựng video (studio-page.tsx → StudioPage, giữ mounted khi đổi tab; CSS riêng style.css); storyboard.ts là luật thuần có test
    features/video-studio/create/          trang "Tạo video": use-*.ts (state + hành động theo nhóm) và mỗi vùng giao diện một component
    shared/ui/, shared/lib/                ô UI (shadcn) và tiện ích kỹ thuật; lib/http.ts là MỘT client HTTP dùng chung (createHttp)
  build/                                   đầu ra đã commit — không sửa tay
  extension/                               extension Chrome (TypeScript)
```

`desktop/` (ngoài `frontend/`): vỏ Electron cho bản cài Windows. `main.cjs` chạy backend bằng Node 26 đi kèm, mở dashboard trong cửa sổ app và để biểu tượng ở khay; `stage.mjs` gom bản chạy của backend, `electron-builder.yml` + `after-pack.cjs` tạo bộ cài. Dữ liệu người dùng ở `%APPDATA%\ChannelCue\data` (qua `REVID_DATA_DIR`, `KENH_DATA`, `VIDEO_STUDIO_DATA`).

- **Chiều import** (`app` → `features` → `dashboard` → `shared`): `app` được lắp feature; feature dùng `dashboard` và `shared`; `dashboard` chỉ dùng `shared`; `shared` không import tầng nào khác. Feature gọi feature khác chỉ qua giao diện công khai nhỏ của bên sở hữu (`planner/open-composer.ts`, `campaigns/index.tsx`). `shared/` ở gốc repo (như `nav.ts`) dùng chung với backend.
- **Một client HTTP**: mọi lời gọi qua `shared/lib/http.ts` (`createHttp`). Mỗi backend khai tên trường báo lỗi (`error` cho Social, `loi` cho Kênh Chat/Dựng video); lỗi luôn là `ApiError(message, status)`. Đừng gọi `axios`/`fetch` trực tiếp trong tab.
- Trang Kênh Chat trong dashboard tách *gọi API* (`api.ts`), *trạng thái* (`context.tsx`), *hiển thị* (các trang). Muốn thêm trang: tạo tệp trang, rồi thêm vào `shared/nav.ts` + `app/routing/registry.tsx`.

### Thêm một tab vào dashboard

1. `shared/nav.ts`: thêm `t(key, nhãn, slug)` vào hub (và `TITLES` nếu cần tiêu đề dài). URL là `/<hub>/<slug>`.
2. `frontend/src/app/routing/registry.tsx`: thêm `key: { component: MyTab }` vào `PAGES`.
3. `npm test` (`dashboard-nav.test.mts` bắt khoá nav thiếu trang; `dashboard-routes.test.mts` kiểm URL không trùng).

## Đăng bài và khóa tài khoản

Social giữ một tác vụ cho mỗi bài. Khi nhận việc, hàng đợi đọc danh sách đích hiện tại và khóa tất cả tài khoản trong cùng giao dịch SQLite. Mỗi lượt có một mã riêng. Cứ 5 phút, tác vụ gia hạn khóa 15 phút. Trigger trong `002-lock-owner.sql` giải phóng khóa theo mã khi kết thúc hoặc thu hồi việc.

Kênh Chat dùng `ErpRepository` cho giao dịch và con trỏ đồng bộ, `ErpSync` cho CSV, Sheets và Drive. Bảng `erp_calendar` do trigger cập nhật từ tài liệu gốc. Scheduler truy vấn theo hạn, gọi kênh bên ngoài giao dịch, sau đó đọc lại và ghi kết quả trong một giao dịch ngắn. Bài đã xóa hoặc chuyển thư mục được bỏ qua.

## Kiểm tra và test

- `npm run typecheck` dùng chung danh sách tệp với bản build backend và kiểm tra thêm widget. Các lệnh build frontend và extension kiểm tra riêng từng phần.
- `npm test` = typecheck + build + build:web + toàn bộ `test/*.test.mts` (không cần dịch vụ ngoài; mỗi test dùng một file SQLite tạm).
- Test nằm chung ở `test/`, đặt tên theo khu vực (`chat-hub-*`, `dashboard-*`, `video-studio-*`, `analytics-*`…). Mã thuần của frontend (không React, không alias `@/`, import có đuôi `.ts`) test được trực tiếp, xem `studio-storyboard.test.mts`.

## Nợ kỹ thuật đã biết (ưu tiên giảm dần)

1. Backend, dashboard, widget và extension bật `strict`, bao gồm `noImplicitAny` và `useUnknownInCatchVariables`. Các dữ liệu JSON ngoài hệ thống và một số bản ghi Social vẫn có kiểu mở. Khi thêm trường, khai báo kiểu cụ thể và kiểm tra giá trị ở nơi tiếp nhận.
2. Trang "Tạo video" đã tách (`features/video-studio/create-video.tsx` 42 dòng; `create/` gồm 8 hook và 11 component). `step-source.tsx` có 142 dòng, `use-product-generation.ts` có 60 dòng. Các luồng tạo storyboard, viết kịch bản, tạo ảnh và video cho bảng đã tách thành workflow thuần với dependency được tiêm qua tham số trong `create/storyboard-workflow.ts` và `create/generation-workflows.ts`, có test `test/studio-storyboard-workflow.test.mts` và `test/studio-generation-workflows.test.mts`. Các hook chỉ nối state. Luồng video dài cũng đã tách theo mẫu này sang `create/long-workflow.ts`, với `use-long-pipeline.ts` nối state. Test `studio-create-render.test.mts` giữ nguyên HTML 14 tình huống và các hành động sửa bản nháp: chạy lại sau mỗi lần sửa; chỉ cập nhật snapshot (`UPDATE_SNAPSHOT=1`) khi cố ý đổi giao diện.
3. Nguồn sự thật của tab nằm ở ba chỗ (`shared/nav.ts`, `TITLES`, `app/routing/registry.tsx`) và được test đối chiếu; có thể gộp thành một bảng khai báo.
4. Hai bộ ô UI: `shared/ui` (dashboard) và `features/video-studio/components/ui.tsx` + `features/video-studio/style.css` (Dựng video; style.css toàn là class riêng, không reset toàn cục). Chuyển studio sang `shared/ui` khi viết lại bằng Tailwind.
5. Tên trường dữ liệu của chat-hub/ERP bằng tiếng Việt (`khach`, `nhan_vien`, `loi`…) — là hợp đồng API, xem `backend/modules/chat-hub/GLOSSARY.md`; đổi tên cần migration.
