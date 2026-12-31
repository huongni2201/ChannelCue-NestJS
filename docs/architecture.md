# Kiến trúc ChannelCue

Xem [quy tắc làm việc theo thư mục](../AGENTS.md) trước khi thay đổi mã và [hướng dẫn kiểm thử](../test/AGENTS.md) để chọn cách xác nhận.

Một repo; mã ứng dụng dùng một `package.json` ở gốc, vỏ cài đặt `desktop/` có `package.json` riêng. Các thư mục cấp một (AI Inspector đi qua `backend/`, `frontend/` và `shared/`, xem [tài liệu riêng](ai-prompt-inspector/README.md)):

| Thư mục | Vai trò | Biên dịch / build |
|---|---|---|
| `backend/` | Máy chủ Node.js 26, một ứng dụng NestJS | `npm run build` → `dist/backend`. Widget của Chat Hub dùng `tsconfig.widget.json` riêng vì chạy trên trình duyệt. |
| `frontend/` | Giao diện web (Vite + React 19 + Tailwind) | `npm run build:frontend` → `frontend/build/*` (đã commit) |
| `shared/` | Mã thuần dùng cả hai phía (`nav.ts`, `lead-text.ts`, `ai-video-provider.ts`, `video-jobs.ts`, `content-review.ts`, `ai-inspector.ts`, `publish-queue.ts`, `research.ts`, `activity.ts`, `video-script.ts`) | Được hai bên import trực tiếp |
| `desktop/` | Vỏ Electron và bộ cài Windows | `npm --prefix desktop run dist` |

Quy tắc phụ thuộc (đừng phá): `frontend` và `backend` **không import mã của nhau**. Backend chỉ *đọc* `frontend/build` và `frontend/assets`; hai phía chỉ nói chuyện qua HTTP. Mã dùng chung phải nằm trong `shared/` và không có phụ thuộc runtime (không React, không Node API).

## Backend

```
backend/
  server.ts          Khởi tạo DB, tạo NestJS (một NestFactory.create), mở listener duy nhất cổng 8788, gọi AppLifecycle.startAll/stopAll
  app.module.ts      Nối các module và dependency (cầu AI cho Video Studio); SocialModule đứng cuối vì giữ route bắt mọi đường dẫn còn lại
  modules/
    social/          API Social: http/ (router, routes/), accounts/, platforms/ (ops), social/, queue/, ai/, analytics/, social.module.ts
    chat-hub/        Kênh Chat: channels/ (Zalo, Facebook, Telegram, Web), domain/ (hộp thư, bot, ERP), http/ (controllers Nest), chat-hub.module.mts
    video-studio/    Dựng video: controllers/, create-helpers.mts, service.mts, Remotion (src/), video-studio.module.mts
    ai-inspector/    API `/api/ai-inspector` (chỉ máy này): trace, phiên bản prompt, playground, kiểm thử
    content-review/  Hội đồng AI: ba AI góp ý, chủ kênh chốt, bài vào Chờ duyệt
  infrastructure/    runtime (PORT), store/SQLite/db/migrate, logger, AppLifecycle (khởi động/tắt module), trang 503 "chưa sẵn sàng", ai-trace/ (ghi nhận, che, lưu lượt gọi AI)
  migrations/        SQL, tự chạy khi khởi động
  ops/               manifest thao tác theo nền tảng (JSON)
```

- Một tiến trình, một cổng, một `tsconfig.json`, một `dist/backend`. Mỗi module sở hữu controller, workflow và dữ liệu của nó; `AppModule` nối dependency. Chat Hub và Video Studio giữ đuôi `.mts`; đường dẫn gốc lấy từ `infrastructure/store.ts`, log đi qua `infrastructure/logger.ts` với scope `chat-hub:…` / `video-studio:…`.
- **Vòng đời**: `server.ts` chạy migration (database có schema mới hơn thì từ chối mở; trước khi nâng cấp database đã có dữ liệu thì chụp `<db>.before-migration-v<N>`) → tạo app → mở cổng → `AppLifecycle.startAll()` (Social boot trước, lỗi thì dừng cả app; Chat Hub và Video Studio khởi động song song, lỗi chỉ hiện ở `/api/health` → `apps.<module>.ok=false`, route của module đó trả 503 cho tới khi sẵn sàng; bản desktop chỉ chờ Social sẵn sàng rồi mở cửa sổ). Tắt: `stopAll()` (module nghiệp vụ trước, Social sau), `app.close()`, rồi đóng DB.
- Queue Social (`queue/`) và hàng đợi render của Video Studio (`service.mts`) giữ cơ chế riêng vì yêu cầu lưu trữ và chạy đồng thời khác nhau.
- **Giọng đọc Video Studio** dùng VieNeu Rust Q8 trên CPU. `voices.mts` dùng chung đối số CLI cho nghe thử, remix, storyboard và hướng dẫn Antigravity. Bản ghi gốc và hồ sơ clone trong `voices/` đi cùng bản sao lưu. Mô hình trong `VIENEU_HOME/models/` cài riêng. Hồ sơ clone được chọn qua `--voice-file` để tránh nhầm với giọng tích hợp trùng tên.
- **Việc tạo video qua AI** (`video-studio/orchestration/`, thử nghiệm sau cờ `VIDEO_ORCHESTRATION=1`): trạng thái nằm hết trong SQLite (`video_projects/assets/jobs/job_attempts`, migration 007), mỗi tài khoản một việc một lúc, việc đã (có thể đã) gửi không bao giờ tự gửi lại mà vào `needs_check`. `VideoProvider` là điểm ghép: `AppModule` nối Gemini và Muse từ `social/ai/webchat/video.ts`; Video Studio không import driver. Không đi qua trình dựng trên máy; tệp AI trả về giữ nguyên byte trong `products/<dự án>/`.
- `ROOT`, `BACKEND_DIR`, `FRONTEND_BUILD`, `FRONTEND_ASSETS` ở `backend/infrastructure/store.ts` là nơi duy nhất tính đường dẫn gốc; đừng ghép `"modules"`/`"src"` bằng tay. Cổng lấy từ `infrastructure/runtime.ts`.
- **Bảo mật**: không có đăng nhập. Từ Internet (qua tunnel) chỉ webhook, `/board`, tệp xác minh Zalo, `/chat-hub/…` và `/phone/<mã>` được qua cổng chung (`denyForwardedRequest`); `/phone/<mã>` (`social/http/phone-page.ts`) mở đúng một bài chờ đăng tay, mã ngẫu nhiên sống 30 phút trong bộ nhớ, chỉ xem, tải tệp và báo “Đã đăng”; trong `/chat-hub/…` chỉ `OPEN_PATH` (webhook, `/web/…`) được trả lời, mọi thứ khác 404; Video Studio và phần còn lại của Social không mở ra Internet. Giữ nguyên ranh giới này khi thêm route. Token/khoá trong `config.json` mã hoá bằng `secret-box` (đọc qua `ConfigStore` hoặc `public-api`, đừng đọc thẳng).

### Route theo module

Tất cả đi qua một listener. [AppModule](../backend/app.module.ts) đăng ký AI Inspector trước các module gọi AI để nạp cấu hình thu thập. Tiếp theo là Chat Hub và Video Studio. Social đứng cuối vì giữ route bắt mọi đường dẫn còn lại.

| Module | URL | Middleware / lỗi / fallback |
|---|---|---|
| AI Inspector | `/api/ai-inspector/…` | Chỉ phục vụ trên máy cục bộ. Xem [hợp đồng API](ai-prompt-inspector/api-contracts.md). |
| Hội đồng AI | `/api/content-review/…` (`connections`, `sessions`, `sessions/:id`, `sessions/:id/actions`) | Chỉ máy này (`infrastructure/local-api.ts`, dùng chung với AI Inspector); lỗi `{ error }`, 409 khi `revision` cũ; thao tác gọi AI trả về ngay, giao diện đọc lại phiên. Xem [quy tắc module](../backend/modules/content-review/AGENTS.md). |
| Chat Hub | `/chat-hub/…` (API, `/web/…` widget, `/board`); công khai ở gốc: `/webhook/…`, `/board`, `/web-widget.js`, `/zalo_verifier…` | `GatewayMiddleware` (CORS dashboard, tệp xác minh Zalo, chặn tunnel, 503 khi chưa sẵn sàng) chỉ cho route của module; lỗi `{ error }` qua `ErrorsFilter` đặt trên từng controller; fallback 404 cho `/chat-hub/…` (JSON ở `/api/`, trống nơi khác) và cho `/webhook/…`, `/web-widget.js`; body đọc thô trong handler (chữ ký webhook) |
| Video Studio | `/video-studio/…` (`machine`, `search`, `results`, `jobs/:id`, `create/…`, `voices/…`, `files/:name`) | `GatewayMiddleware` riêng (Host local, CORS local, origin của chính trang); lỗi `{ error }`; fallback 404 `{ error: 'Không có' }`; upload đọc stream thô |
| Social | `/api/health`, `/api/state`, `/api/runs`, còn lại router Social (`handleRequest`: API, media, dashboard SPA, 404) | Guard toàn cục trong `server.ts` (`denyForwardedRequest`, Host/Origin, CORS) chạy trước mọi module |

### Thêm tính năng ở backend

| Việc | Làm ở đâu |
|---|---|
| Route API Social mới | `backend/modules/social/http/routes/<tên>.ts` gọi `route(method, regex, handler)`, thêm một dòng import vào `routes/index.ts`. Route trùng bị chặn lúc nạp. |
| Thao tác (op) cho một nền tảng | Thêm object vào mảng `ops` trong `backend/ops/<nền tảng>.json` (không cần code). |
| Kênh chat mới | Cài đặt `Channel` (`modules/chat-hub/channels/channel.mts`), `register()` ở `bootstrap.mts`. |
| Endpoint của chat-hub | Controller (`@ChatHubController()`) trong `modules/chat-hub/http/controllers/`, thêm vào `CONTROLLERS` ở `chat-hub.module.mts` (trước các controller fallback). Route cần gọi từ Internet phải khớp `OPEN_PATH` (`http/nest/support.mts`). |
| Endpoint của video-studio | Chọn controller theo chức năng trong `modules/video-studio/controllers/`. Đăng ký controller mới trước `VideoNotFoundController` trong `video-studio.module.mts`. |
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
    features/<nhóm>/                       mỗi nghiệp vụ một thư mục (UI, hook, state, API): agent, ai-inspector, analytics, approvals, campaigns, chat-hub, content-review, customer-care,
                                           engage, ideas, javis, lab, marketing, orchestrator, planner, social-inbox, system, video-studio
    features/chat-hub/                     trang Kênh Chat: api.ts (HTTP), context.tsx (trạng thái), mỗi trang một tệp
    features/planner/open-composer.ts      giao diện mở composer (Javis, Lab, shell gọi qua đây)
    features/video-studio/                 tab Dựng video (studio-page.tsx → StudioPage, giữ mounted khi đổi tab; CSS riêng style.css); storyboard.ts là luật thuần có test
    features/video-studio/create/          trang "Tạo video": use-*.ts (state + hành động theo nhóm) và mỗi vùng giao diện một component
    shared/ui/, shared/lib/                ô UI (shadcn) và tiện ích kỹ thuật; lib/http.ts là MỘT client HTTP dùng chung (createHttp)
  build/                                   đầu ra đã commit — không sửa tay
```

`desktop/` (ngoài `frontend/`): vỏ Electron cho bản cài Windows. `main.cjs` chạy backend bằng Node 26 đi kèm, mở dashboard trong cửa sổ app và để biểu tượng ở khay; `stage.mjs` gom bản chạy của backend, `electron-builder.yml` + `after-pack.cjs` tạo bộ cài. Dữ liệu người dùng ở `%APPDATA%\channelcue-desktop\data` (qua `REVID_DATA_DIR`, `CHAT_HUB_DATA`, `VIDEO_STUDIO_DATA`).

- **Chiều import** (`app` → `features` → `dashboard` → `shared`): `app` được lắp feature; feature dùng `dashboard` và `shared`; `dashboard` chỉ dùng `shared`; `shared` không import tầng nào khác. Feature gọi feature khác chỉ qua giao diện công khai nhỏ của bên sở hữu (`planner/open-composer.ts`, `campaigns/index.tsx`). `shared/` ở gốc repo (như `nav.ts`) dùng chung với backend.
- **Một client HTTP**: mọi lời gọi qua `shared/lib/http.ts` (`createHttp`). Cả ba module trả thông báo lỗi trong `error`. Client chuyển lỗi thành `ApiError(message, status)`. Đừng gọi `axios`/`fetch` trực tiếp trong tab.
- Trang Kênh Chat trong dashboard tách *gọi API* (`api.ts`), *trạng thái* (`context.tsx`), *hiển thị* (các trang). Muốn thêm trang: tạo tệp trang, rồi thêm vào `shared/nav.ts` + `app/routing/registry.tsx`.

### Thêm một tab vào dashboard

1. `shared/nav.ts`: thêm `t(key, nhãn, slug)` vào hub (và `TITLES` nếu cần tiêu đề dài). URL là `/<hub>/<slug>`.
2. `frontend/src/app/routing/registry.tsx`: thêm `key: { component: MyTab }` vào `PAGES`.
3. `npm test` (`dashboard-nav.test.mts` bắt khoá nav thiếu trang; `dashboard-routes.test.mts` kiểm URL không trùng).

## Đăng bài và khóa tài khoản

Social giữ một tác vụ cho mỗi bài. Khi nhận việc, hàng đợi đọc danh sách đích hiện tại và khóa tất cả tài khoản trong cùng giao dịch SQLite. Mỗi lượt có một mã riêng. Cứ 5 phút, tác vụ gia hạn khóa 15 phút. Trigger trong `002-lock-owner.sql` giải phóng khóa theo mã khi kết thúc hoặc thu hồi việc.

Hàng đợi trình duyệt trong RAM (`enqueueTask`) giữ cùng các khóa đó trong lúc chạy; tài khoản đang bận thì việc chờ rồi thử lại. Lời gọi chạy thẳng đi qua `withAccountLock` (`runOpLocked`, `runJobNow`).

Kênh Chat dùng `ErpRepository` cho giao dịch và con trỏ đồng bộ, `ErpSync` cho CSV, Sheets và Drive. Bảng `erp_calendar` do trigger cập nhật từ tài liệu gốc. Scheduler truy vấn theo hạn, gọi kênh bên ngoài giao dịch, sau đó đọc lại và ghi kết quả trong một giao dịch ngắn. Bài đã xóa hoặc chuyển thư mục được bỏ qua.

## Soạn lịch đăng từ Google Sheet

Ảnh/video của mọi bài đăng nằm trong `DATA_DIR/media`; SQLite chỉ giữ `media[].url`. `createPost`/`updatePost` ghi data URL ra `media/post-<hash>`, xoá tệp khi không còn bài nào dùng, và lúc khởi động chuyển bài cũ còn base64 ra tệp.

Sheet là cửa soạn thứ hai, bài vẫn đi qua `createPost`/`updatePost` và publisher. Một Apps Script **riêng** của chủ (không gắn trong Sheet, vì người sửa Sheet đọc được mã gắn kèm) chạy 5 phút một lần:

1. `POST /webhook/post-sheet` gửi dòng; `social/social/sheet-posts.ts` nối ID dòng với bài trong `db.postSheet` và trả kết quả hoặc phần tệp còn thiếu.
2. `POST /webhook/post-sheet/media` gửi khúc 20MB; `social/social/sheet-media.ts` ghép thành `media/sheet-*`. Bài trỏ tới tệp bằng `media[].url`, không nhét base64.

Cả hai cửa mở ra Internet, kiểm header `x-post-sheet-secret` (khoá `postSheetSecret`, tách khỏi `sheetSecret`) trước khi đọc body. Chat Hub giữ cửa và khoá, Social gắn nghiệp vụ qua `bindPostSheet` trong `chat-hub/public-api.mts`. Mã script lấy ở `GET /chat-hub/api/post-sheet/script`, chỉ trên máy chạy app.

Quy tắc an toàn: chỉ chủ đặt `duyet` (mã duyệt chỉ do trigger sửa ô ghi); sửa dòng đã duyệt thì về `nhap` và bản đang hẹn dừng ngay; mã duyệt gắn cả phiên bản tệp Drive (`md5Checksum`), tệp đổi sau khi duyệt hoặc trong lúc tải thì phải duyệt lại; xoá dòng đang chờ thì app được báo `huy`, bài đang đăng dừng ở nơi kế tiếp và Sheet giữ ID tới khi app xác nhận đã huỷ; bài đã xoá hoặc đưa về nháp trong app không tự sống lại. Tệp `sheet-*` đã ghép xong không tự xoá; phần tải dở (`sheet-*.part`) bỏ quá 7 ngày bị xoá khi một tệp mới bắt đầu.

## Kiểm tra và test

- `npm run typecheck` kiểm tra backend, mã dùng chung, widget và [mã dựng video](../backend/modules/video-studio/tsconfig.json). Remotion biên dịch JSX khi dựng video. [Root.tsx](../backend/modules/video-studio/src/Root.tsx) khai báo cảnh mặc định. [Trình dựng](../backend/modules/video-studio/render-storyboard.mts) tạo `props.json` riêng trong thư mục của từng lượt dựng.
- Dashboard dùng `npm run build:frontend` để kiểm tra kiểu và đóng gói giao diện. `class-variance-authority`, `clsx` và `tailwind-merge` chỉ dùng ở bước build web. Giữ React và Remotion trong phụ thuộc chạy vì desktop cần dựng video. NestJS yêu cầu `rxjs` qua peer dependency.
- `npm test` chạy typecheck, build backend và widget, build web rồi chạy toàn bộ `test/*.test.mts`. [Thiết lập môi trường test](../test/helpers/env.mts) tách thư mục dữ liệu tạm cho từng tiến trình. Các ca cần SQLite dùng [withTestDb](../test/helpers/db.mts) để tạo DB riêng.
- Test nằm chung ở `test/`, đặt tên theo khu vực (`chat-hub-*`, `dashboard-*`, `video-studio-*`, `analytics-*`…). Mã thuần của frontend (không React, không alias `@/`, import có đuôi `.ts`) test được trực tiếp, xem `studio-storyboard.test.mts`.

## Nợ kỹ thuật đã biết (ưu tiên giảm dần)

1. Backend, dashboard và widget bật `strict`, bao gồm `noImplicitAny` và `useUnknownInCatchVariables`. Các dữ liệu JSON ngoài hệ thống và một số bản ghi Social vẫn có kiểu mở. Khi thêm trường, khai báo kiểu cụ thể và kiểm tra giá trị ở nơi tiếp nhận.
2. Khi sửa trang Tạo video, giữ logic trong `create/storyboard-workflow.ts`, `create/generation-workflows.ts` và `create/long-workflow.ts`. Các hook nối workflow với trạng thái giao diện. Chạy `studio-create-render.test.mts` để kiểm tra HTML và thao tác sửa bản nháp. Chỉ cập nhật snapshot khi chủ ý đổi giao diện.
3. Nguồn sự thật của tab nằm ở ba chỗ (`shared/nav.ts`, `TITLES`, `app/routing/registry.tsx`) và được test đối chiếu; có thể gộp thành một bảng khai báo.
4. Hai bộ ô UI: `shared/ui` (dashboard) và `features/video-studio/components/ui.tsx` + `features/video-studio/style.css` (Dựng video; style.css toàn là class riêng, không reset toàn cục). Chuyển studio sang `shared/ui` khi viết lại bằng Tailwind.

## Hợp đồng dữ liệu

Các module dùng tên trường tiếng Anh. Xem [bảng đối chiếu Chat Hub và ERP](../backend/modules/chat-hub/GLOSSARY.md). Dùng cơ sở dữ liệu mới. Khi cập nhật máy chủ, triển khai đồng thời dashboard và widget, rồi tạo lại mã Google Sheets nếu có dùng.

## Xác nhận tin nhắc và trạng thái dashboard

Migration `005-drip-delivery.sql` giữ nguyên lịch sử và thêm `drip_sent.sending`. Worker nhận quyền gửi bằng một câu lệnh có điều kiện theo cặp hội thoại và luật. Khi kênh báo lỗi, worker trả quyền và thử lại tối đa ba lần tính cả lần đầu. Sau khi kênh xác nhận, worker ghi `sent_at` trước khi ghi lịch sử chat. Nếu máy dừng giữa chừng hoặc ghi xác nhận thất bại, hàng còn `sending = 1` sẽ không tự gửi lại. Cần đối chiếu với lịch sử trên kênh trước khi quyết định xử lý thủ công.

Dashboard lấy trạng thái Facebook từ `accounts[].health` trong `GET /api/state`. Nút làm mới đọc trạng thái đã lưu. Nút kiểm lại gọi API kiểm tra tài khoản rồi tải lại dashboard.

Hồ sơ ở `/setup/business-profile`. API `POST /chat-hub/api/business-profile` nhận đủ tên, ngành và hai mảng từ khoá, đối thủ (tối đa 10 mục mỗi mảng). Chỉ yêu cầu riêng `{"remove":true}` mới xoá hồ sơ.

Sau khi build giao diện, chạy `node test/dashboard-smoke.mts` bằng Chrome đã cài. Bài kiểm tra dùng dữ liệu giả, chặn toàn bộ yêu cầu mạng của trang.

## Dữ liệu frontend và các màn hình lớn

- `frontend/src/shared/lib/http.ts` dùng chung cho Social, Chat Hub và Video Studio. Từng dịch vụ giữ tiền tố và tên trường lỗi riêng. `ApiError.status` bằng 0 khi kết nối thất bại. Yêu cầu đã huỷ không hiển thị lỗi mạng.
- `useRemote` trong `frontend/src/shared/lib/use-remote.ts` quản lý một nguồn đọc cho mỗi lần dùng hook. Khi đổi hàm tải, hook bỏ dữ liệu cũ và huỷ yêu cầu trước. Tải nền không chồng lượt. Lỗi tạm thời giữ bản đã tải của cùng nguồn. Lệnh ghi do tính năng quản lý và không được tự động thử lại.
- `dashboard/queries.ts` tách dữ liệu tổng quan, danh mục và chế độ chăm sóc. `AppProvider` đọc trạng thái mỗi 4 giây. `useDashboardSource` cập nhật các bộ đếm và hộp thư mỗi 30 giây hoặc khi nhận sự kiện làm mới. [InboxContext](../frontend/src/dashboard/inbox-source.tsx) chia sẻ danh sách với thanh điều hướng. Quét tài khoản là thao tác riêng.
- `features/javis/tryon.tsx` ghép các thành phần trong `tryon/`. API, tỷ lệ ảnh, thư viện, lịch sử và kết quả có tệp riêng. Chỉ cập nhật lịch sử mỗi 5 giây khi có tác vụ đang đợi hoặc đang chạy.
- `features/planner/composer/` tách API, dựng dữ liệu bài đăng, chọn giờ, nơi đăng và viết theo nền tảng. Đổi tài khoản dùng dữ liệu đã lưu. Chỉ nút tải lại nơi đăng mới yêu cầu quét trực tiếp.

### Các nguồn dữ liệu và module Social

- Các màn hình marketing, chiến dịch, trợ lý, tác vụ, phòng thí nghiệm, phân tích và hàng đợi kết quả dùng `useRemote` cho dữ liệu đọc. Tác vụ gửi hoặc khởi tạo vẫn được thực hiện riêng theo thao tác người dùng.
- `platforms/tiktok.ts` xuất danh mục thao tác, kế hoạch và các hàm từ `tiktok-data.ts` (phiên, URL, phân tích phản hồi) và `tiktok-rate.ts` (nhịp và hạn mức).
- `social/browser-session.ts` sở hữu vòng đời phiên trình duyệt, cookie và kiểm tra đăng nhập. Các thao tác Facebook dùng phiên qua module này. `social/browser-groups.ts` phụ trách tìm, đọc và tham gia nhóm.
- `ai/webchat/media.ts` xử lý chờ và tải ảnh/video; `reply-status.ts` nhận diện phản hồi tạm. Các driver giữ hợp đồng import từ `common.ts`.

### Marketing, chăm khách và trợ lý

- `social/marketing.ts` đăng ký nhịp chạy và tổng hợp bộ đếm. Các file `marketing-approvals.ts`, `marketing-radar.ts`, `marketing-leads.ts`, `marketing-bumps.ts` và `marketing-groups.ts` sở hữu nghiệp vụ tương ứng. `marketing-shared.ts` dùng chung trạng thái và quyền đưa việc vào hàng đợi. Radar và bump được xử lý theo nhịp scheduler.
- `outreach-settings.ts` lưu cấu hình, ý định và mẫu tin. `outreach-drafting.ts` tạo bản nháp và gọi AI. `outreach.ts` quản lý hàng đợi, duyệt và gửi.
- `ai/agent-state.ts` sở hữu cấu hình, hạn mức và cờ dừng; `agent-tools.ts` triển khai thao tác; `agent.ts` điều phối lượt chạy và lịch.
- `chat-hub/domain/reply-model.mts` dựng yêu cầu model và fallback; `reply-rules.mts` chứa quy tắc xử lý chữ, bộ nhớ, giờ hoạt động; ReplyEngine điều phối một lượt trả lời.
- Frontend dùng `pollUntil` cho các phiên đăng nhập và QR. Mỗi lượt chỉ có một yêu cầu đọc đang chạy và tự dừng khi hết hạn, hoàn tất hoặc bị huỷ. Đóng form thêm kênh dừng theo dõi giao diện, cửa sổ đăng nhập server vẫn có vòng đời riêng. Zalo cá nhân dùng số thế hệ đăng nhập nhằm bỏ qua QR, phiên và reconnect từ lượt cũ.

## CRM, trung tâm cảnh báo và mức sử dụng AI

- Migration `006-crm-ai-usage.sql` thêm CRM theo khóa khách hàng hiện có, độc lập với trạng thái cuộc hội thoại. Giai đoạn gồm khách mới, đã tư vấn, báo giá, chốt đơn, không thành công. Khách có CRM được giữ khi dọn hội thoại cũ. API khách hàng trả số lượng theo giai đoạn, hỗ trợ lọc và xuất CSV có ghi chú. Không tự gộp người ở các nền tảng khác nhau.
- Hồ sơ doanh nghiệp chuẩn nằm trong ConfigStore của Chat Hub. Cấu hình Social thương hiệu cũ được nhập một lần lúc bootstrap, ưu tiên hồ sơ đang lưu. Dữ liệu cũ thiếu tên/ngành được giữ thành bản nháp. Hai đường dẫn UI trước đây cùng mở một form. Social đọc/ghi qua public API Chat Hub.
- Trung tâm cảnh báo tổng hợp tài khoản, module, Chat Hub, render, hàng đợi và ngưỡng AI. Các nguồn lỗi riêng hiển thị trạng thái không tải được.
- `ai_usage_events` ghi số token do provider báo cáo, lượt gọi API và lượt bắt đầu tác vụ AI trình duyệt. Các đơn vị tách riêng và không phải hóa đơn. Báo cáo từ ngày triển khai, không suy diễn chi phí tiền thật. Ngưỡng ngày là cảnh báo, hạn mức credit Agent dùng cơ chế quota hiện có. Kiểm thử bằng `node test/product-smoke.mts` sau build.
Đơn giá tùy chọn theo nhà cung cấp/model, một loại đơn vị mỗi cặp để tránh cộng trùng. Tiền ước tính VND dùng số token tổng trên 1.000 hoặc giá trên mỗi lượt, áp dụng đơn giá hiện hành cho khoảng xem. Không có đơn giá mặc định.

## Sao lưu, khôi phục và phát hành

- Desktop cung cấp menu khay Sao lưu dữ liệu và Khôi phục dữ liệu. Backend nhận IPC shutdown, dừng module và ghi trạng thái SQLite; thao tác dữ liệu chỉ chạy khi backend đã thoát thành công. Nếu dùng server ngoài, đóng server trước khi dùng CLI.
- CLI `npm run backup -- create <thư mục mới>` tạo một thư mục bao gồm snapshot SQLite nhất quán, media, profiles, lab, shots, .env trong thư mục Social, dữ liệu Chat Hub và dữ liệu Video Studio được quản lý. Log, thư mục dựng tạm và cache Chrome tự tạo lại được trong hồ sơ (`BROWSER_CACHE` ở `backup.ts`) không nằm trong bản sao. Bản sao chứa thông tin đăng nhập, giữ riêng tư. Dùng `npm run backup -- verify <thư mục>` kiểm tra SHA-256, cấu trúc và SQLite, rồi `npm run backup -- restore <thư mục>` khi server dừng. Khi khôi phục, dữ liệu trước đó giữ với hậu tố `.cc-before-...`. Nếu đường dẫn trong .env của bản sao khác máy đích, khôi phục bị từ chối để tránh mở nhầm DB. Marker `.maintenance` ghi loại thao tác và pid. Sao lưu bị ngắt thì marker tự được dọn ở lần mở sau (sao lưu không sửa dữ liệu gốc); khôi phục bị dừng bất thường hoặc hoàn tác chưa đầy đủ thì marker chặn khởi động để đối chiếu dữ liệu cũ trước khi tiếp tục. Khôi phục vẫn chạy được khi database hiện tại đã hỏng.
- Dashboard polling gọi `/api/state?compact=1` bỏ payload đính kèm. Khi mở bài cần sửa, frontend lấy đầy đủ qua `GET /api/posts/:id`. API state cũ vẫn trả nguyên dữ liệu. Dashboard gửi kèm `version` đang giữ; không có gì mới thì `dashboardPoll` trả `{ unchanged: true }` và trang không vẽ lại (mỗi phút vẫn có một lượt đủ).
- `desktop/stage.mjs` chọn đầu ra biên dịch khớp nguồn và tài nguyên runtime cần thiết, thay cho chép toàn bộ dist hoặc backend. Chỉ dùng Node 26. Bộ cài không đưa dữ liệu runtime, log và ảnh kiểm thử vào gói.
- E2E chạy với `npm run test:e2e` sau build, gồm Chrome với fixture và một server thật dùng DB tạm. Bộ desktop đã đóng gói kiểm qua `npm run test:desktop:e2e`.

## Ý tưởng nội dung

Tín hiệu (bài đối thủ, câu khách hỏi) → kho ý tưởng → người chọn → `page-plan.ts` soạn bài chờ duyệt, `post-images.ts` tạo ảnh AI nền → `publisher.ts` đăng → kết quả quay lại prompt sinh ý. Kênh Chat cấp câu chưa có đáp án qua `listKnowledgeGaps` trong `public-api.mts`.

Thay đổi hành vi: ở chế độ "AI tự chăm sóc", chiến dịch bình luận cũ chuyển sang chờ duyệt cho tới khi bật "Đăng không cần duyệt".

## Tìm tài liệu trên máy

`KnowledgeBase.search` là cửa chung cho bot Kênh Chat và Social Inbox. Mặc định dùng FTS5. Khi bật `RAG_MODE`, `domain/hybrid-search.mts` gộp FTS với cosine chính xác trên vector trong `chunk_embeddings` bằng Reciprocal Rank Fusion, loại mã hàng mâu thuẫn, rồi chấm lại bằng cross-encoder nếu có. Câu gõ không dấu chỉ dùng FTS kèm lọc mã hàng, vì model chấm quá thấp. `rag_state.generation` tăng bằng trigger mỗi khi đoạn tài liệu thay đổi; kho chưa đồng bộ, thiếu model, lỗi hoặc quá giờ đều quay về FTS.

Thư mục model (đặt ngoài thư mục cài đặt, không tự tải) gồm các tệp ONNX, `tokenizer.json`, `tokenizer_config.json` và `manifest.json`:

```json
{
  "license": "MIT",
  "embedding": { "model": "embed.onnx", "tokenizer": "embed-tokenizer.json", "tokenizerConfig": "embed-tokenizer_config.json", "dimensions": 384, "queryPrefix": "query: ", "passagePrefix": "passage: ", "maxTokens": 512 },
  "reranker": { "model": "rerank.onnx", "tokenizer": "rerank-tokenizer.json", "tokenizerConfig": "rerank-tokenizer_config.json" },
  "thresholds": { "cosine": 0.85, "rerank": 0 },
  "files": { "embed.onnx": "<sha256>" }
}
```

`files` phải liệt kê SHA-256 của mọi tệp được dùng. Số trong `thresholds` ở trên chỉ minh hoạ: hiệu chỉnh trên tập `tune` cho từng model; chưa có `cosine` thì hybrid không chạy. `reranker` là tuỳ chọn. `onnxruntime-node` và `@huggingface/tokenizers` đang là devDependencies nên bản cài desktop chỉ có FTS; chuyển sang dependencies khi model đạt tiêu chí.

## Chọn AI trong Social và Video Studio

Social mặc định dùng Antigravity (`agy`) cho văn bản, ảnh, thử trang phục và viết lại bài. Mỗi tác vụ (trừ video) có thể chọn riêng Codex CLI (`ai/codex.ts`, thay ChatGPT web), Gemini hoặc Muse web qua `aiUse`. Bài đăng nhóm dùng `ai/webchat/rewrite.ts`, xử lý song song với agy (tuần tự với nhà cung cấp khác) và giữ bản gốc khi bản viết lại lỗi. Video Studio vẫn có thể dùng Gemini API cho kịch bản.

Tạo video bắt buộc dùng tài khoản AI web. `shared/ai-video-provider.ts` đọc lựa chọn video, sau đó xét cấu hình ảnh, nhà cung cấp chung và nghiên cứu của phiên bản cũ. Bỏ chọn video sẽ ngừng kế thừa. Hàng đợi Tạo bằng AI chỉ nhận việc mới cho nhà cung cấp video đã chọn. Việc đã xếp hàng và lượt thử lại giữ nguyên nhà cung cấp và tài khoản ban đầu.

## Nhiều lĩnh vực

Một app phục vụ nhiều lĩnh vực (du lịch, thời trang…). Lĩnh vực mặc định có mã `default`. Thiết kế: [spec](superpowers/specs/2026-12-31-shop-context-in-content-design.md). Chỉ có một lĩnh vực thì màn hình, prompt và dữ liệu ghi ra như trước.

**Request.** Giao diện gửi header `x-field-id` (`shared/fields.ts`) kèm mọi request. `infrastructure/field-request.ts` trả 400 với mã lạ, và chỉ chạy đường nằm trong `FIELD_PATHS` trong lĩnh vực đó (`AsyncLocalStorage` ở `infrastructure/fields.ts`). Đường còn lại (bot, Hộp thư, CRM, chăm khách, Trợ lý tự chạy) và request từ tunnel luôn ở mặc định. **Route nội dung mới phải thêm vào `FIELD_PATHS`**, không thì nó đọc và ghi vào mặc định mà không báo lỗi.

**Nơi lưu.**

| Dữ liệu | Chỗ lưu |
| --- | --- |
| Danh sách lĩnh vực; hồ sơ, mô tả, giọng, lịch Page, cài đặt ý tưởng của lĩnh vực khác | `db.fields` |
| Page thuộc lĩnh vực nào | `db.pageFields` |
| Bài, ý tưởng, đối thủ, ghi nhớ, bài AI, nghiên cứu, video mẫu | trường `fieldId` trên bản ghi; thiếu là của mặc định, không ghi cho mặc định |
| Hồ sơ của mặc định | cấu hình Chat Hub như trước |
| Dự án và video Video Studio | `video_projects.field_id`, `video_outputs` (migration 055); thư mục hay video không có dòng là của mặc định |
| Bản nháp trong trình duyệt | khoá qua `fieldKey` |

**Việc nền không có request** (hẹn giờ, đăng bài, hội đồng, tạo ảnh) lấy lĩnh vực từ chính bản ghi: `runInField(fieldIdOf(record), …)`. Ngược lại, hẹn giờ hay hàng đợi khởi động giữa một request sẽ giữ lĩnh vực của request đó; `jobQueue` chạy mỗi việc trong ngữ cảnh của người xếp, hàng đợi mới cũng phải vậy.

**Page.** Có từ hai lĩnh vực thì chỉ đăng được bằng Page cùng lĩnh vực với bài; Page chưa gán thì không đăng. Kênh Chat chỉ đăng, và bot chỉ trả lời, trên Page của lĩnh vực mặc định. Xoá lĩnh vực bị chặn khi còn dữ liệu đăng ký qua `registerFieldUse`. Khung Evergreen vào Page chọn bài theo lĩnh vực của Page; khung vào nhóm, trang cá nhân theo lĩnh vực lúc tạo (`fieldId` trên khung, thiếu là mặc định).

**Bình luận.** Bình luận, trả lời, thả cảm xúc, ẩn và nhắn riêng dưới tên Page bị chặn ở `assertActingAs` (`social/browser.ts`) nếu Page không thuộc lĩnh vực đang chạy: chiến dịch, luật bình luận, lead và Trợ lý chỉ dùng được Page của mặc định; bài đăng và bình luận đầu theo lĩnh vực của bài. Màn cấu hình các việc này vẫn liệt kê mọi Page, sai thì báo lỗi lúc chạy. Luật bình luận dưới bài app đã đăng cho lĩnh vực khác chỉ được ẩn, không trả lời hay nhắn riêng (`comment-actions.ts`).
