# ChannelCue

ChannelCue được phát triển từ [RevidAPI Social](https://github.com/Revidapi-com/revidapi-social).

Dashboard automation mạng xã hội chạy **hoàn toàn trên máy bạn** (localhost), đóng gói thành ứng dụng desktop. Bạn đăng nhập trong cửa sổ trình duyệt riêng của từng kênh — app không đọc mật khẩu, không qua server trung gian.

Hỗ trợ: **Facebook · TikTok · Zalo** (kiến trúc mở, thêm nền tảng bằng 1 file JSON).

## Cài đặt từ mã nguồn

### Bước 1. Chuẩn bị Node.js 26

Cài Node.js 26.x. Bản đã chạy thử là 26.13.1. Không cần cài cơ sở dữ liệu: ChannelCue dùng SQLite có sẵn trong Node (`node:sqlite`) và tự tạo file `data/channelcue.db` lần đầu chạy. Muốn đổi chỗ lưu, đặt `CHANNELCUE_DB` trong `.env` (sao chép từ `.env.example`) thành đường dẫn file khác. Mỗi file DB chỉ được một tiến trình ChannelCue mở cùng lúc.

### Bước 2. Chạy ứng dụng

```sh
npm ci          # cài phụ thuộc cho backend và dashboard
npm run build   # build backend (giao diện đã build sẵn trong frontend/build)
npm start
```

Mở http://127.0.0.1:8788. Social, Kênh Chat, Dựng video và [AI Inspector](docs/ai-prompt-inspector/README.md) dùng chung một máy chủ NestJS. Khi khởi động, máy chủ chạy các migration trong `backend/migrations/`. Social và Kênh Chat dùng chung SQLite. Kênh Chat lưu cấu hình và phiên đăng nhập trong `CHAT_HUB_DATA`. Dựng video quản lý tệp trên máy.

### Hàng đợi nằm trong SQLite

Việc nền (`post.publish`, `job.run`, `op`) và khóa tài khoản nằm trong bảng `cc_tasks` và `cc_account_locks`. Xem số việc đang chờ, đang chạy, bị chặn hoặc đã hết lượt thử trong trường `queue` của `/api/health`.

### Bản desktop (Windows)

Người dùng cuối cài file `ChannelCue-Setup-<phiên bản>.exe` (cài cho riêng người dùng, không cần quyền quản trị). Vỏ Electron trong `desktop/` khởi động backend bằng Node 26 đi kèm, mở dashboard trong cửa sổ app và để biểu tượng ở khay hệ thống; đóng cửa sổ chỉ ẩn xuống khay để lịch đăng bài vẫn chạy, thoát hẳn ở menu khay. Backend chỉ nghe `127.0.0.1:8788`. Dữ liệu (SQLite, log, media, video) nằm ở `%APPDATA%\channelcue-desktop\data`; muốn đặt biến môi trường thì tạo file `.env` ở đó. Cần Google Chrome cài sẵn (Playwright dùng Chrome của máy).

Các chương trình sau **không đi kèm bộ cài**, chỉ cài khi dùng tới tính năng tương ứng:

| Chương trình | Dùng cho | Ghi chú |
|---|---|---|
| `cloudflared` | Địa chỉ HTTPS cho webhook Facebook/Zalo OA khi không có tên miền riêng | `winget install Cloudflare.cloudflared` |
| `agy` | Nhà cung cấp AI mặc định, ghế Gemini của Hội đồng AI | Cài rồi đăng nhập theo hướng dẫn của Google |
| `codex` (Codex CLI) | Lựa chọn ChatGPT của Social, ghế ChatGPT của Hội đồng AI | Đăng nhập bằng `codex login` |
| `claude` (Claude Code CLI) | Ghế Claude của Hội đồng AI | Đăng nhập bằng `claude auth login` |
| `yt-dlp` | Tải video ở tab Nghiên cứu để dựng lại bằng tiếng Việt | Đặt trong `%USERPROFILE%\.channelcue\bin` hoặc PATH |
| [VieNeu Rust](https://github.com/vuisme/VieNeu-TTS-Rust/releases/tag/v0.2.8) | Giọng đọc ngoại tuyến cho Video Studio | Giải nén vào `%LOCALAPPDATA%\Programs\VieNeu-Rust\v0.2.8` rồi chạy `.\vieneu.exe download --model q8 --with-clone` tại đó. Nếu cài nơi khác, đặt `VIENEU_RUST` trỏ tới tệp chạy và `VIENEU_HOME` trỏ tới thư mục chứa `models/`. |

Đường dẫn riêng và các biến môi trường khác nằm trong [.env.example](.env.example).

```sh
npm ci                      # một lần, ở thư mục gốc
npm --prefix desktop ci     # một lần, cài Electron và electron-builder
npm run desktop:dist        # build backend + giao diện, rồi tạo desktop/dist/ChannelCue-Setup-*.exe
npm run desktop             # chạy thử vỏ Electron trên mã nguồn hiện tại (cần đã `npm run build`)
```

Bản cài chưa ký số nên Windows SmartScreen sẽ cảnh báo; chưa có tự cập nhật.

**Bản 2.0 không đọc được dữ liệu của bản 1.x.** App từ chối mở và giữ nguyên dữ liệu cũ; đổi tên thư mục dữ liệu để bắt đầu mới. Bản sao lưu 1.x cũng không khôi phục được vào 2.0.

Sao lưu qua menu khay hoặc tắt server rồi chạy `npm run backup -- create <thư-mục-mới>`. Xem [cách kiểm tra và khôi phục bản sao](docs/architecture.md#sao-lưu-khôi-phục-và-phát-hành).

Cookie tài khoản và phiên Zalo cá nhân được mã hoá trên đĩa; khoá gắn với tài khoản Windows đang dùng và không nằm trong bản sao lưu, nên chuyển sang máy khác phải dán lại cookie. Muốn mang cả cookie đi, đặt `CHANNELCUE_SECRET_KEY` (giữ cùng một giá trị ở hai máy) **trước khi** thêm tài khoản.

### Bước 3. Thêm kênh

Trên dashboard bấm **Thêm kênh** → chọn nền tảng → **Mở cửa sổ đăng nhập** → tự đăng nhập.

### Lỗi hay gặp

| Hiện tượng | Cách sửa |
|---|---|
| `node` / `npm` is not recognized | Chưa cài Node, hoặc chưa mở lại CMD sau khi cài |
| `EADDRINUSE 8788` | Nếu cổng đang dùng cho bản cài gốc, chạy ChannelCue trên cổng khác. |

## 1. Thành phần

```
ChannelCue/
├── backend/                  # máy chủ (TypeScript, NestJS, Node.js 26)
│   ├── server.ts             # khởi động NestJS, một listener cổng 8788
│   ├── app.module.ts         # nối các module
│   ├── modules/
│   │   ├── ai-inspector/     # theo dõi lượt gọi AI và kiểm thử prompt
│   │   ├── social/           # Social: router API, accounts, ops, executor, jobs, queue…
│   │   ├── chat-hub/         # Kênh Chat (hộp thư, bot, ERP)
│   │   ├── video-studio/     # Dựng video (Remotion)
│   │   └── content-review/   # Hội đồng AI đánh giá bài trước khi vào Chờ duyệt
│   ├── infrastructure/       # runtime, SQLite, logger, vòng đời module
│   ├── migrations/           # file SQL tự chạy khi khởi động
│   └── ops/                  # manifest tính năng từng nền tảng (facebook.json, tiktok.json, zalo.json)
├── frontend/                 # giao diện web (Vite + React + Tailwind + shadcn/ui)
│   ├── src/                  # dashboard, gồm features/chat-hub/ và features/video-studio/
│   ├── build/                # index.html đã đóng gói và commit
│   └── assets/               # logo
├── desktop/                  # ứng dụng Electron và bộ cài Windows
├── shared/                   # mã dùng chung hai phía (nav.ts: bảng route của dashboard)
├── test/                     # test của cả backend và frontend
├── tsconfig.json             # build toàn bộ backend/ (modules, infrastructure) + shared sang dist/
└── data/                     # SQLite, media và hồ sơ Chrome khi chạy từ mã nguồn
```

Xem [kiến trúc và cách mở rộng ứng dụng](docs/architecture.md).

## 2. Cấu hình và sử dụng

Đổi sang cổng 8792 bằng PowerShell: `$env:PORT=8792; npm start`. Trên macOS/Linux: `PORT=8792 npm start`. Server lắng nghe trên `127.0.0.1`. API không có đăng nhập, nên chỉ nhận request ghi từ dashboard (cổng này và Vite 5173); thêm origin khác bằng `ALLOWED_ORIGINS` (phân tách bằng dấu phẩy, ví dụ `http://localhost:3000`).

### Thêm tài khoản — 2 cách

| Cách | Thao tác | Khi nào dùng |
|---|---|---|
| **Đăng nhập trực tiếp** | *Thêm tài khoản* → chọn nền tảng → **Mở cửa sổ đăng nhập** → đăng nhập trong cửa sổ Chrome vừa mở → app tự bắt cookie và lưu kênh | Muốn có profile Chrome bền, vân tay ổn định cho từng kênh |
| **Dán cookie / Import hàng loạt** | Dán `c_user=...; xs=...` hoặc mỗi dòng 1 chuỗi | Khi đã có sẵn cookie |

#### Đăng nhập trực tiếp hoạt động thế nào

1. Server mở **Google Chrome thật** (không phải Chromium bundled) với một **profile riêng** trong `data/profiles/pf_<platform>_<id>/`.
2. Bạn đăng nhập bình thường trong cửa sổ đó — mật khẩu, 2FA, QR, Google… đều được; app **không đọc** mật khẩu.
3. Server chờ đến khi cookie đăng nhập (`c_user`+`xs` với Facebook, `sessionid` TikTok, `zpsid` Zalo) xuất hiện, rồi lưu cookie + UA + `profileId` vào tài khoản.
4. Các lần chạy sau **mở lại đúng profile đó** (`launchPersistentContext`): cookie, localStorage, cache GPU/font, lịch sử… giữ nguyên ⇒ vân tay không đổi giữa các lần chạy, giống một trình duyệt được dùng hằng ngày thay vì một máy “sạch” mới tinh.

Profile nằm trong `data/profiles/`, xoá tài khoản là xoá luôn profile. Có thể xoá tay: `DELETE /api/profiles/:profileId`.

Vì sao không dùng Chromium của Playwright: UA in ra `HeadlessChrome/...`, `navigator.webdriver` khác biệt và thiếu profile thật — dễ bị chấm điểm tự động. Code dùng Chrome thật khi có (`/Applications/Google Chrome.app`), chỉ fallback Chromium khi máy không cài Chrome, và bật sẵn `--disable-blink-features=AutomationControlled` + script che `navigator.webdriver`/ngôn ngữ/plugins.

Cookie bắt buộc: **Facebook** `c_user` + `xs`, **TikTok** `sessionid`, **Zalo** `zpsid`.

**Zalo — chạy từ server:** hầu hết API Zalo mã hoá tham số bằng `zaloSecretKey` (32 ký tự) lấy từ phiên trình duyệt. Thêm/sửa tài khoản → ô **Extra (JSON)**:

```json
{ "zaloSecretKey": "<dán secretKey>", "serviceMap": { "chat": "https://tt-chat9.zing.vn" } }
```

`zaloSecretKey` để trống thì các op Zalo chỉ chạy được trong trình duyệt của app. `serviceMap` không cần khai báo nếu dùng host mặc định — chỉ ghi đè khi Zalo đổi route.

### Chạy một tính năng

Tab **Tính năng** → chọn nền tảng → chọn op → chọn tài khoản → điền params → **▶ Chạy**. Kết quả hiện ngay request/response, đồng thời ghi vào bảng `cc_runs`.

### Hàng đợi đăng bài

Tab **Hàng đợi** liệt kê từng nơi đang chờ đăng: phần còn lại của bài đang đăng, bài hoãn vì hạn mức và bài hẹn giờ. Nơi đang đăng không nằm trong danh sách.

### Đăng nhóm: lọc, bốc ngẫu nhiên và AI viết lại

- Ở bước chọn nhóm có ô lọc không phân biệt dấu, nút **Chọn hết kết quả lọc** và **Ngẫu nhiên 10/20/50/100** (bốc trong kết quả đang lọc, bỏ nhóm cần duyệt).
- **Viết lại bằng AI** (tuỳ chọn, mặc định tắt): dùng CLI trên máy (`agy`, mặc định, hoặc `codex`) hay trình duyệt ẩn vào web Gemini / Muse, mỗi nhóm một bản khác nhau, lưu vào lượt đăng rồi mới đăng theo nhịp như cũ. Bản nào lỗi thì đăng bản gốc.
- Thiết lập một lần ở **Thiết lập → Cài đặt & API key**: nhà cung cấp, tài khoản AI (thêm ở **Thêm kênh**, nên dùng “Đăng nhập trực tiếp”), chạy ẩn/hiện, đường dẫn Chrome và số tab song song cho từng loại AI (1–12, mặc định 4).
- Rủi ro: điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản AI có thể bị khoá; Gemini dùng đăng nhập Google nên đồng bộ cookie `.google.com` là đồng bộ cả tài khoản. Selector của hai trang nằm ở `backend/modules/social/ai/webchat/*.ts` (hằng `SEL`) và chưa kiểm chứng với tài khoản thật.

### Hội đồng AI

Ba AI (ChatGPT, Gemini, Claude) góp ý một bài trước khi bài vào **Chờ duyệt**, trong một nhóm chat như ở công ty, mỗi AI giữ một vai: Chuyên viên nội dung, Chăm sóc khách hàng, Kiểm duyệt nội dung; bạn là Giám đốc. Mở ở **Đăng bài → Hội đồng AI**, hoặc bấm **Đưa vào hội đồng** ở một ý tưởng đã chọn. Cần chọn Page trong Lịch đăng Page trước.

- Trình tự: kế hoạch → góp ý → bạn chốt kế hoạch → Chuyên viên nội dung viết → góp ý → bạn chốt nội dung → bài chờ duyệt. App không tự duyệt, lên lịch hay đăng.
- Bản nội dung hết lỗi thì hội đồng tự thử nâng bản: chỉ sửa đúng câu được góp ý, hai bên chấm mù, cùng chọn mới thay. Tốn thêm 3 lượt, không đủ lượt thì bỏ qua.
- Trong ô nhắn: không gắn tag là nhắn cả nhóm (Chuyên viên nội dung trả lời), `@chatgpt`, `@gemini`, `@claude` gọi riêng, `@chỉđạo` ra chỉ đạo.
- Gọi AI thật, tính vào hạn mức gói của bạn. Mỗi phiên mặc định 12 lượt, tối đa 60.
- Để không phát sinh phí, `codex` phải đăng nhập bằng gói ChatGPT, `claude` bằng gói claude.ai (không dùng khoá API). Bạn xác nhận một lần trong app là credit ChatGPT bằng 0 và đã tắt tự nạp, Usage credits của Claude đã tắt, AI credits của Antigravity đã tắt.
- Ghế Claude chỉ dành cho chủ máy, không dùng trên bản cài phát cho người khác.

## 3. Việc chạy trong trình duyệt của app

- **Quét & úp bài** (Tiếp thị → Nhóm): quét bài nhóm, quét bình luận, lấy nhóm đã tham gia, úp bài; bật quét nhóm tự động (tối thiểu 15 phút một lượt, chỉ chạy khi app mở).
- **Chăm khách**: gửi tin Messenger đã duyệt bằng hồ sơ của tài khoản; app kiểm đúng người nhận trước khi gõ.
- **Ghi request → tạo op** (Tính năng → Ghi request mới).
- **Giữ an toàn tài khoản**: nút *Dừng khẩn cấp*; tài khoản bị chặn/checkpoint được nghỉ 24 giờ; hạn mức mỗi ngày (1200 bài đọc, 600 bình luận, 30 lượt úp) và hạn mức nhắn tin; gửi tin và úp bài chỉ chạy với kênh đã **đăng nhập trực tiếp**.

## 4. Viết thêm tính năng (manifest op)

Mỗi nền tảng là 1 file `backend/ops/<platform>.json`. Thêm op = thêm object vào mảng `ops`:

```json
{
  "platform": "facebook",
  "label": "Facebook",
  "hosts": ["www.facebook.com", "facebook.com"],
  "loginUrl": "https://www.facebook.com/",
  "cookieDomain": ".facebook.com",
  "requiredCookies": ["c_user", "xs"],
  "ops": [
    {
      "id": "comment.create",
      "label": "Bình luận bài viết",
      "category": "Comment",
      "method": "POST",
      "url": "https://www.facebook.com/api/graphql/",
      "headers": { "content-type": "application/x-www-form-urlencoded" },
      "bodyTemplate": "av={{cookie.c_user}}&doc_id={{doc_id}}&variables={{variables|url}}",
      "params": [
        { "name": "doc_id", "label": "doc_id", "type": "string", "required": true },
        { "name": "variables", "label": "Variables", "type": "json", "required": true }
      ],
      "expect": { "jsonError": true },
      "captureNeeded": false,
      "notes": "doc_id lấy từ mục Ghi request"
    }
  ]
}
```

Trường quan trọng:

| Trường | Ý nghĩa |
|---|---|
| `id`, `label`, `category` | định danh & hiển thị trong UI |
| `method`, `url` | `url` có thể chứa `{{param}}` |
| `headers` | có thể chứa placeholder |
| `bodyTemplate` | body dạng chuỗi; `bodyType: "json"` để tự set content-type |
| `params[]` | form UI tự sinh: `string \| number \| bool \| json \| textarea \| file` |
| `expect` | điều kiện coi là thành công: `status`, `contains`, `notContains`, `jsonError` |
| `captureNeeded` | `true` = chưa xác định endpoint, UI sẽ cảnh báo |
| `referenceOnly` | tự sinh: op không gửi được bằng 1 HTTP request từ server (`MULTI`/`LOCAL`/`WS`, hoặc URL dựng động) → hiện badge *chỉ tham khảo*, nút Chạy bị khoá |
| `docIds` | map doc_id dùng chung cho nhiều op GraphQL |

Placeholder hỗ trợ: `{{ten_param}}`, `{{cookie.xs}}`, `{{account.userAgent}}`, `{{docIds.xxx}}`, và filter `|url` (URL-encode), `|json`, `|b64`, `|num`, `|bool`.

Ngoài manifest tĩnh, mọi op lưu từ mục **Ghi request** được ghi vào SQLite (`customOps`) và hiện trong UI với badge **Captured**.

## 5. Proxy / nhiều IP

Mỗi tài khoản có trường `proxy` dạng `http://user:pass@host:port` (hỗ trợ cả `https://` proxy qua CONNECT) hoặc `socks5://user:pass@host:port` (`socks5h://` cũng được; tên miền luôn do proxy phân giải). Đã kiểm thử HTTP, HTTPS và SOCKS5 (HTTP qua đường hầm SOCKS5, có/không user-pass). Trình duyệt Chrome của Playwright không hỗ trợ SOCKS5 có user-pass: dùng SOCKS5 không mật khẩu (whitelist IP) cho phần đăng nhập bằng Chrome.

## 6. Bảo mật & pháp lý

- Cookie = quyền truy cập tài khoản. Thông tin phiên trong file SQLite (`data/channelcue.db`), bản sao lưu và dữ liệu cũ cần được bảo vệ bằng quyền truy cập phù hợp.
- App chỉ gọi thẳng tới nền tảng bằng cookie của bạn; không có server trung gian, không telemetry.
- Tự động hoá Facebook/TikTok/Zalo có thể **vi phạm Điều khoản sử dụng** của họ và dẫn tới khoá tài khoản. Dùng cho tài khoản của chính bạn, có trách nhiệm, tần suất thấp. Tác giả không chịu trách nhiệm cho việc khoá tài khoản.

## 7. API nhanh (cho tích hợp)

| Endpoint | Mô tả |
|---|---|
| `GET /api/state` | toàn bộ accounts/jobs/logs/stats |
| `GET /api/ops` | toàn bộ manifest |
| `POST /api/accounts` | thêm account `{platform,label,cookies,proxy}` |
| `POST /api/accounts/bulk` | import nhiều dòng cookie |
| `POST /api/accounts/:id/check` | kiểm tra phiên còn sống |
| `POST /api/run` | chạy 1 op `{accountId,opId,params}` |
| `POST /api/jobs` + `POST /api/jobs/:id/run` | tạo & chạy job |
| `POST /api/login-sessions` | mở cửa sổ Chrome đăng nhập trực tiếp `{platform,label,proxy}` |
| `GET /api/login-sessions` · `GET /api/login-sessions/:id` | trạng thái phiên đăng nhập (`opening`→`waiting`→`done`) |
| `POST /api/login-sessions/:id/cancel` | huỷ phiên, đóng cửa sổ |
| `GET/DELETE /api/profiles/:id` | xem/xoá profile Chrome của kênh |
| `POST /api/browser/run` · `GET /api/browser/run` | giao và xem việc quét/úp bài trong trình duyệt của app |
| `GET/PATCH /api/auto-scan` | lịch quét nhóm tự động |
| `POST/DELETE /api/browser/recorder` | bắt đầu/dừng ghi request; `POST …/save` lưu thành op |
| `PATCH /api/settings {automationPaused}` | dừng khẩn cấp |
| `POST /api/custom-ops` | lưu op tự tạo |

## 8. Kiểm thử

```bash
npm test
```

`npm test` kiểm tra kiểu, build backend, widget và dashboard, rồi chạy các tệp `test/*.test.mts` với dữ liệu tạm. Các bài kiểm thử trình duyệt và desktop chạy riêng bằng `npm run test:e2e` và `npm run test:desktop:e2e`.

Để kiểm tra nhanh, chạy `npm run typecheck` cho backend, mã dùng chung, widget và mã dựng video Remotion, hoặc `npm run build:frontend` cho dashboard. Cả hai đều bật `strict`, `noUnusedLocals` và `noUnusedParameters`. Trước khi xóa một hàm được export, hãy kiểm tra cả nơi gọi và các điểm đăng ký động vì TypeScript có thể bỏ qua export không còn nơi dùng.

Sau khi `npm test` thành công, chạy các lệnh sau từ gốc repo trên Windows có Chrome và đã cài phụ thuộc trong `desktop/`.

```bash
npm run test:e2e
npm --prefix desktop run pack
npm run verify:release -- --unpacked
npm run test:desktop:e2e
```

Bộ E2E trình duyệt kiểm tra dashboard, dựng MP4 hai cảnh và chạy server với DB tạm. Bước `pack` tạo lại `desktop/dist/win-unpacked`. Bài thử Electron mở ứng dụng ba lần với hồ sơ tạm, kiểm tra lưu cài đặt, sao lưu, khôi phục và dừng backend. Để xác minh cả bộ cài NSIS, chạy `npm run desktop:dist` rồi `npm run verify:release`.

Khi sửa backend, chạy `npm run build` để tạo lại các tệp chạy. Lệnh `npm run dev` theo dõi đầu ra đã build. Khi sửa giao diện, dùng `npm run dev:frontend` để xem trực tiếp ở cổng 5173, gọi API ở 8788. Chạy `npm run build:frontend` rồi commit `frontend/build/index.html` cùng mã nguồn.

## 9. Hạn chế đã biết

- Đăng nhập trực tiếp cần máy có GUI (mở được cửa sổ Chrome); chạy server không màn hình thì dán cookie.
- Profile Chrome chỉ mở được 1 phiên tại một thời điểm — đang chạy job của kênh đó thì không mở lại profile đó được (Facebook: chờ hồ sơ rảnh tối đa 90 giây, không mở phiên thứ hai bằng cookie; nền tảng khác dùng context tạm).
- Endpoint các op GraphQL của Facebook/TikTok phụ thuộc `doc_id` lấy từ mục Ghi request; khi nền tảng đổi doc_id, op cần cập nhật.
- Chưa có UI quản lý phiên bản op / rollback.


