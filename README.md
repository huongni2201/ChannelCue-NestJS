# ChannelCue

ChannelCue được phát triển từ [RevidAPI Social](https://github.com/Revidapi-com/revidapi-social).

**Tiện ích ChannelCue cho Chrome** có sẵn trên dashboard. Xem [cách cài đặt](#tải-extension-chrome).

Dashboard automation mạng xã hội chạy **hoàn toàn trên máy bạn** (localhost), kèm extension Chrome để lấy phiên đăng nhập từ trình duyệt của chính bạn — không cần nhập mật khẩu vào app, không qua server trung gian.

Hỗ trợ: **Facebook · TikTok · Zalo** (kiến trúc mở, thêm nền tảng bằng 1 file JSON).

---


## Cài đặt từ đầu (máy chưa có gì)

### Bước 1. Chuẩn bị Node.js 26

Cài Node.js 26.x. Bản đã chạy thử là 26.13.1. Không cần cài cơ sở dữ liệu: ChannelCue dùng SQLite có sẵn trong Node (`node:sqlite`) và tự tạo file `data/channelcue.db` lần đầu chạy. Muốn đổi chỗ lưu, đặt `CHANNELCUE_DB` trong `.env` (sao chép từ `.env.example`) thành đường dẫn file khác. Mỗi file DB chỉ được một tiến trình ChannelCue mở cùng lúc.

### Bước 2. Chạy ứng dụng

```sh
npm ci          # một lần cho cả repo (một package.json, một lockfile)
npm run build   # build backend (giao diện đã build sẵn trong frontend/build)
npm start
```

Mở http://127.0.0.1:8788. Backend dùng NestJS và Express, với parser riêng để phục vụ file, webhook và upload; Social, Kênh Chat và Dựng video là ba module trong cùng một ứng dụng NestJS. Các API cũ giữ nguyên URL. Trạng thái Social và lịch sử thực thi được lưu trong SQLite. Kênh Chat lưu hộp thư, tài liệu, ERP, nhật ký và vé trong cùng file SQLite (các file SQL ở `migrations/` tự chạy khi khởi động). Cấu hình có bí mật, phiên Zalo và phiên quản trị vẫn là file trong `KENH_DATA` và Dựng video quản lý tệp trên máy.

### Hàng đợi nằm trong SQLite

Việc nền (`post.publish`, `job.run`, `op`) và khóa tài khoản nằm trong bảng `cc_tasks` và `cc_account_locks`, nên tắt app giữa chừng không mất việc: khi khởi động lại, việc đang chạy dở được đưa về hàng đợi. Các file SQL trong `migrations/` tự chạy lúc khởi động. `/api/health` có trường `queue` (queued, running, blocked, dead).

Test không cần dịch vụ ngoài: mỗi test tự tạo một file SQLite tạm và xóa sau khi xong.

### Bản desktop (Windows)

Người dùng cuối cài file `ChannelCue-Setup-<phiên bản>.exe` (cài cho riêng người dùng, không cần quyền quản trị). Vỏ Electron trong `desktop/` khởi động backend bằng Node 26 đi kèm, mở dashboard trong cửa sổ app và để biểu tượng ở khay hệ thống; đóng cửa sổ chỉ ẩn xuống khay để lịch đăng bài vẫn chạy, thoát hẳn ở menu khay. Backend vẫn nghe `127.0.0.1:8788` nên extension Chrome nối vào như cũ. Dữ liệu (SQLite, log, media, video) nằm ở `%APPDATA%\ChannelCue\data`; muốn đặt biến môi trường thì tạo file `.env` ở đó. Cần Google Chrome cài sẵn (Playwright dùng Chrome của máy).

```sh
npm ci                      # một lần, ở thư mục gốc
npm --prefix desktop ci     # một lần, cài Electron và electron-builder
npm run desktop:dist        # build backend + giao diện + extension, rồi tạo desktop/dist/ChannelCue-Setup-*.exe
npm run desktop             # chạy thử vỏ Electron trên mã nguồn hiện tại (cần đã `npm run build`)
```

Bản cài chưa ký số nên Windows SmartScreen sẽ cảnh báo; chưa có tự cập nhật.

Phiên bản 1.5.0 bổ sung CRM, trung tâm cảnh báo, hồ sơ doanh nghiệp thống nhất, quản lý mức sử dụng AI và sao lưu/khôi phục. Sao lưu qua menu khay hoặc tắt server rồi chạy `npm run backup -- create <thư-mục-mới>`. Khi khôi phục, ứng dụng giữ dữ liệu trước đó; cần kiểm tra bản sao và cấu hình đường dẫn máy đích.

Cookie tài khoản và phiên Zalo cá nhân được mã hoá trên đĩa; khoá gắn với tài khoản Windows đang dùng và không nằm trong bản sao lưu, nên chuyển sang máy khác phải dán lại cookie. Muốn mang cả cookie đi, đặt `CHANNELCUE_SECRET_KEY` (giữ cùng một giá trị ở hai máy) **trước khi** thêm tài khoản.

### Bước 3. Cài extension Chrome

Xem mục **Tải extension Chrome** bên dưới. Sau đó mở Facebook, bấm biểu tượng ChannelCue để gửi cookie sang dashboard.

### Lỗi hay gặp

| Hiện tượng | Cách sửa |
|---|---|
| `node` / `npm` is not recognized | Chưa cài Node, hoặc chưa mở lại CMD sau khi cài |
| Extension báo không kết nối được | Dashboard chưa chạy — mở Terminal gõ `npm start` |
| `EADDRINUSE 8788` | Nếu cổng đang dùng cho bản cài gốc, chạy ChannelCue trên cổng khác. |

## 1. Thành phần

```
ChannelCue/
├── backend/                  # máy chủ (TypeScript, NestJS, Node.js 26)
│   ├── server.ts             # khởi động NestJS, một listener cổng 8788
│   ├── app.module.ts         # nối các module
│   ├── modules/
│   │   ├── social/           # Social: router API, accounts, ops, executor, jobs, queue…
│   │   ├── chat-hub/         # Kênh Chat (hộp thư, bot, ERP)
│   │   └── video-studio/     # Dựng video (Remotion)
│   ├── infrastructure/       # runtime, SQLite, logger, vòng đời module
│   ├── migrations/           # file SQL tự chạy khi khởi động
│   └── ops/                  # manifest tính năng từng nền tảng (facebook.json, tiktok.json, zalo.json)
├── frontend/                 # giao diện web (Vite + React + Tailwind + shadcn/ui)
│   ├── src/                  # mã nguồn của dashboard (kể cả Kênh Chat và Dựng video ở features/video-studio/)
│   ├── build/                # bản build đã commit: index.html (một tệp) — backend chỉ đọc thư mục này
│   ├── assets/               # logo và gói extension (channelcue-extension.zip)
│   └── extension/            # extension Chrome (TypeScript), build ra extension/dist
├── shared/                   # mã dùng chung hai phía (nav.ts: bảng route của dashboard)
├── test/                     # test của cả backend và frontend
├── tsconfig.json             # build toàn bộ backend/ (modules, infrastructure) + shared sang dist/
└── data/                  # media, hồ sơ Chrome và dữ liệu nhập từ bản cũ
```

Yêu cầu Node.js 26.x và dependency npm. Cách tổ chức mã, quy tắc phụ thuộc và cách mở rộng: [docs/architecture.md](docs/architecture.md).

## 2. Chạy app

```bash
cd ChannelCue
npm run build
npm start
# → http://127.0.0.1:8788
```

Đổi sang cổng 8792 bằng PowerShell: `$env:PORT=8792; npm start`. Trên macOS/Linux: `PORT=8792 npm start`. Server lắng nghe trên `127.0.0.1`. API không có đăng nhập, nên chỉ nhận request ghi từ dashboard (cổng này và Vite 5173) và extension ChannelCue; thêm origin khác bằng `ALLOWED_ORIGINS` (phân tách bằng dấu phẩy, ví dụ `http://localhost:3000`).

### Thêm tài khoản — 3 cách

| Cách | Thao tác | Khi nào dùng |
|---|---|---|
| **Đăng nhập trực tiếp** | *Thêm tài khoản* → chọn nền tảng → **Mở cửa sổ đăng nhập** → đăng nhập trong cửa sổ Chrome vừa mở → app tự bắt cookie và lưu kênh | Muốn có profile Chrome bền, vân tay ổn định cho từng kênh |
| **Extension** | Cài extension → đăng nhập web như bình thường → mở popup → **Đồng bộ tài khoản này** | Không muốn mở thêm cửa sổ; dùng đúng profile Chrome bạn đang dùng |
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

`zaloSecretKey` để trống thì các op Zalo chỉ chạy được bằng extension (tab đã đăng nhập, extension tự lấy key). `serviceMap` không cần khai báo nếu dùng host mặc định — chỉ ghi đè khi Zalo đổi route.

### Chạy một tính năng

Tab **Tính năng** → chọn nền tảng → chọn op → chọn tài khoản → điền params → **▶ Chạy**. Kết quả hiện ngay request/response, đồng thời ghi vào bảng `cc_runs`.

### Chạy hàng loạt / hẹn giờ

Tab **Hàng đợi** → **Tạo job**: chọn op, nhiều tài khoản, và `paramSets` (mảng JSON, mỗi phần tử là 1 bộ nội dung). Job chạy tuần tự có delay (cấu hình ở *Cài đặt*), có thể lặp mỗi N giây.

### Đăng nhóm: lọc, bốc ngẫu nhiên và AI viết lại

- Ở bước chọn nhóm có ô lọc không phân biệt dấu, nút **Chọn hết kết quả lọc** và **Ngẫu nhiên 10/20/50/100** (bốc trong kết quả đang lọc, bỏ nhóm cần duyệt).
- **Viết lại bằng AI** (tuỳ chọn, mặc định tắt): trình duyệt ẩn vào web ChatGPT / Gemini / Muse, mỗi nhóm một bản khác nhau, lưu vào lượt đăng rồi mới đăng theo nhịp như cũ. Bản nào lỗi thì đăng bản gốc.
- Thiết lập một lần ở **Thiết lập → Cài đặt & API key**: nhà cung cấp, tài khoản AI (thêm ở **Thêm kênh**, nên dùng “Đăng nhập trực tiếp”), chạy ẩn/hiện, đường dẫn Chrome và số tab song song cho từng loại AI (1–12, mặc định 4).
- Rủi ro: điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản AI có thể bị khoá; Gemini dùng đăng nhập Google nên đồng bộ cookie `.google.com` là đồng bộ cả tài khoản; ChatGPT có thể gặp Cloudflare. Selector của ba trang nằm ở `src/ai/webchat/*.ts` (hằng `SEL`) và chưa kiểm chứng với tài khoản thật.

## 3. Extension Chrome

Tải tiện ích ChannelCue từ dashboard rồi giải nén để nạp vào Chrome.

Tính năng extension:

- **Đồng bộ phiên**: đọc cookie qua `chrome.cookies` (không đọc mật khẩu), gửi về `127.0.0.1:8788`.
- **Đồng bộ tất cả nền tảng** đang đăng nhập trong 1 lần bấm.
- **Ghi request → tạo op**: bật *Bắt đầu ghi*, thao tác trên web (đăng bài, gửi tin…), popup liệt kê request bắt được kèm nút *Lưu thành op*. Request được chuyển thành manifest có placeholder `{{param}}` để chạy lại.
- **Chạy trong trang** (`RUN_FETCH`): thực thi request bằng `fetch` của chính trang với `credentials: include`, dùng khi endpoint chặn request từ IP server.
- Cài đặt server URL ở trang *Cài đặt extension*.

> Extension **không** chạy nền tự động đăng bài. Mọi thao tác ghi (đăng/gửi) do bạn chủ động bấm.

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
      "notes": "doc_id lấy từ extension recorder"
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

Ngoài manifest tĩnh, mọi op lưu qua extension recorder được ghi vào SQLite (`customOps`) và hiện trong UI với badge **Captured**.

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
| `POST /api/extension/sync` | extension đẩy cookie vào |
| `POST /api/custom-ops` | lưu op từ recorder |

## 8. Kiểm thử

```bash
npm test
```

`npm test` kiểm tra kiểu, build cả ba phần và chạy các ca kiểm tra cục bộ. TypeScript bật `strict` cho toàn bộ backend trong `tsconfig.json`, mã dùng chung và widget chat. Frontend và extension có cấu hình riêng.

Khi sửa backend, chạy `npm run build` để tạo lại các tệp chạy. Khi sửa giao diện, chạy `npm run build:frontend` (ghi `frontend/build/`, đã commit) và `npm run dev:frontend` để xem trực tiếp trong lúc sửa (cổng 5173, gọi API ở 8788). Lệnh `npm run dev` theo dõi đầu ra đã build. Các URL JavaScript trong HTML vẫn trỏ tới tệp đã biên dịch. Repo dùng gói JavaScript đóng sẵn của giao diện nghiên cứu Dựng video.

## 9. Hạn chế đã biết

- Đăng nhập trực tiếp cần máy có GUI (mở được cửa sổ Chrome); chạy server không màn hình thì dùng extension hoặc dán cookie.
- Profile Chrome chỉ mở được 1 phiên tại một thời điểm — đang chạy job của kênh đó thì không mở lại profile đó được (app tự fallback sang context tạm).
- Endpoint các op GraphQL của Facebook/TikTok phụ thuộc `doc_id` lấy từ recorder; khi nền tảng đổi doc_id, op cần cập nhật.
- Hàng đợi chạy trong process server: tắt app là dừng.
- Chưa có UI quản lý phiên bản op / rollback.
## Tải extension Chrome

1. Với dashboard đang chạy, mở [Tải tiện ích ChannelCue](http://127.0.0.1:8788/channelcue-extension.zip). Gói ZIP cũng có sẵn trong [repo](frontend/assets/channelcue-extension.zip).
2. Giải nén ra một thư mục. (Dev: nguồn TypeScript ở [frontend/extension](frontend/extension); `npm ci` ở thư mục gốc rồi `npm run build:extension` ghi `frontend/extension/dist/` — nạp thẳng thư mục này — và sinh lại gói ZIP.)
3. Mở `chrome://extensions`, bật **Developer mode**.
4. Bấm **Load unpacked**, chọn thư mục chứa `manifest.json`. Nếu đang dùng bản RevidAPI Social cũ, tắt bản cũ trước khi bật bản ChannelCue.
5. Mở cài đặt tiện ích và bấm **Kiểm tra kết nối**. Nếu dashboard dùng cổng khác 8788, nhập địa chỉ tương ứng.
6. Extension 1.5.0 hỗ trợ đồng bộ phiên ChatGPT và Muse. Gemini cần đăng nhập trực tiếp qua cửa sổ riêng trong dashboard. Khi nâng extension, nạp lại để Chrome dùng phiên bản mới.

## Giấy phép

[PolyForm Noncommercial 1.0.0](LICENSE): được clone, sửa, dùng cho cá nhân, học tập, nghiên cứu, tổ chức phi lợi nhuận.
**Không được dùng vào mục đích thương mại** (bán lại, dịch vụ thu phí, dùng trong doanh nghiệp kiếm lời). Cần bản thương mại, liên hệ revidapi.com.
