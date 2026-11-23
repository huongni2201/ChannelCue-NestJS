# ChannelCue

ChannelCue được phát triển từ [RevidAPI Social](https://github.com/Revidapi-com/revidapi-social).

**⬇ Tải tiện ích Chrome từ upstream:** [revidapi-social-extension.zip](https://github.com/Revidapi-com/revidapi-social/releases/latest/download/revidapi-social-extension.zip) — giải nén, mở `chrome://extensions`, bật Developer mode, bấm Load unpacked.

Dashboard automation mạng xã hội chạy **hoàn toàn trên máy bạn** (localhost), kèm extension Chrome để lấy phiên đăng nhập từ trình duyệt của chính bạn — không cần nhập mật khẩu vào app, không qua server trung gian.

Hỗ trợ: **Facebook · TikTok · Zalo** (kiến trúc mở, thêm nền tảng bằng 1 file JSON).

---


## Cài đặt từ đầu (máy chưa có gì)

### Bước 1. Chuẩn bị Node.js 26 và PostgreSQL

Cài Node.js 26.x. Bản đã chạy thử là 26.13.1. Mở terminal tại thư mục chứa `package.json` và sao chép `.env.example` thành `.env`. Thay cả hai chỗ `REPLACE_ME` bằng cùng một mật khẩu dài ngẫu nhiên gồm chữ và số.

Nếu dùng Docker Compose, chạy `docker compose up -d --wait postgres`. Nếu đã có PostgreSQL, tạo database riêng và đặt `DATABASE_URL` trong `.env` tới database đó. Tài khoản ứng dụng cần quyền tạo bảng và chỉ mục trong schema đích.

### Bước 2. Chạy ứng dụng

```sh
npm ci
npm ci --prefix apps/kenh-chat
npm ci --prefix apps/dung-video
npm run build
npm start
```

Mở http://127.0.0.1:8788. Backend dùng NestJS và Express, với parser riêng để phục vụ file, webhook và các ứng dụng nhúng. Các API cũ giữ nguyên URL. Trạng thái Social và lịch sử thực thi được lưu trong PostgreSQL. Kênh Chat lưu hộp thư, tài liệu và ERP trong schema PostgreSQL `kenh_chat` và Dựng video quản lý tệp trên máy.

### Chuyển dữ liệu Social từ bản cũ

1. Dừng bản cũ rồi sao lưu thư mục `data/` và dữ liệu riêng của các app con. Khi thử trên bản sao, chú ý các bài đã đến giờ vì scheduler sẽ nhận việc ngay sau khi ứng dụng khởi động.
2. Đặt `data/db.json` và `data/runs.jsonl` ở vị trí cũ hoặc đặt `REVID_DATA_DIR` tới thư mục chứa chúng. Lần đầu kết nối database trống, app tạo bảng và nhập dữ liệu trong một transaction. Nếu có dòng lỗi, transaction sẽ rollback. Các lần sau app đọc từ PostgreSQL. Media và profile Chrome cần được sao chép cùng các thư mục gốc.
3. Kiểm tra `/api/health`, `/api/state`, `/api/runs`, đối chiếu tài khoản và giờ hẹn. `/api/health` trả HTTP 503 nếu Kênh Chat hoặc Dựng video chưa sẵn sàng. Trường `apps` hiển thị trạng thái của từng phần. Dùng một tiến trình dashboard cho mỗi database. Khóa PostgreSQL bảo vệ các scheduler hiện vẫn dùng trạng thái trong bộ nhớ.
4. Sao lưu PostgreSQL bằng `pg_dump` và kiểm tra bản phục hồi. Các tệp JSON ban đầu chỉ phản ánh thời điểm chuyển đổi. Khi quay lại bản cũ, cần đối soát bài đã đăng kể từ lúc chuyển để tránh lặp.

### Chuyển Kênh Chat từ SQLite sang PostgreSQL

1. Dừng bản Kênh Chat cũ và sao lưu toàn bộ thư mục dữ liệu, gồm cả các tệp WAL/SHM nếu có. Giải nén gói cập nhật đè vào thư mục mã nguồn ChannelCue. Dùng Node.js 26.x và cài các thư viện theo Bước 2 và chạy `npm run build` tại thư mục gốc.
2. Trong `.env`, đặt `DATABASE_URL` như phần cài đặt và đặt `KENH_DATA` thành đường dẫn tuyệt đối tới thư mục đang chứa `kho.db`. Ví dụ trên Windows có thể dùng `C:/ChannelCue/apps/kenh-chat/data`. Database phải cho tài khoản ứng dụng tạo schema `kenh_chat`, hoặc quản trị viên tạo schema này trước và cấp quyền sở hữu cho tài khoản ứng dụng.
3. Chạy `npm run migrate:chat` để nhập và xem số lượng bản ghi trước khi khởi động các kênh. Lệnh này yêu cầu có `kho.db` khi nhập lần đầu. Khi cài mới với thư mục dữ liệu trống, dùng thẳng `npm start`. Mở Kênh Chat cũng tự thực hiện bước nhập khi tìm thấy kho cũ. Một lần nhập thành công được ghi nhận trong cùng giao dịch. Chạy lại không chép trùng.
4. Chạy `npm start` rồi mở `/kenh-chat/`. Kiểm tra một hội thoại, tìm tài liệu bằng tiếng Việt không dấu và mở dữ liệu ERP. Quy tắc dọn tin cũ sau 90 ngày vẫn chạy khi mở hộp thư. Chỉ chạy một backend Kênh Chat cho mỗi database để các bộ nhận tin và lịch đăng có một tiến trình phụ trách.
5. Sao lưu PostgreSQL cùng thư mục `KENH_DATA` chứa cấu hình, tệp phiên và hồ sơ trình duyệt. Bản `kho.db` cũ chỉ phản ánh dữ liệu trước khi chuyển. Nếu cần quay lại, dừng bản mới và đối soát tin nhắn, thay đổi ERP, bài đã đăng kể từ thời điểm chuyển.

### Hàng đợi nằm trong PostgreSQL

Việc nền (`post.publish`, `job.run`, `op`) và khóa tài khoản nằm trong bảng `cc_tasks` và `cc_account_locks`, nên tắt app giữa chừng không mất việc: khi khởi động lại, việc đang chạy dở được đưa về hàng đợi. Các file SQL trong `migrations/` tự chạy lúc khởi động. `/api/health` có trường `queue` (queued, running, blocked, dead).

Test cần một PostgreSQL thật: chạy `docker compose up -d --wait postgres`, rồi đặt `TEST_DATABASE_URL` trong `.env` bằng đúng giá trị `DATABASE_URL`. Mỗi test tự tạo schema tạm riêng và xóa sau khi xong; thiếu biến này thì các test DB bị bỏ qua.

### Bước 3. Cài extension Chrome

Xem mục **Tải extension Chrome** bên dưới. Sau đó mở Facebook, bấm icon RevidAPI Social để gửi cookie sang dashboard.

### Lỗi hay gặp

| Hiện tượng | Cách sửa |
|---|---|
| `node` / `npm` is not recognized | Chưa cài Node, hoặc chưa mở lại CMD sau khi cài |
| Extension báo không kết nối được | Dashboard chưa chạy — mở Terminal gõ `npm start` |
| `EADDRINUSE 8788` | Nếu cổng đang dùng cho bản cài gốc, chạy ChannelCue trên cổng khác. |

## 1. Thành phần

```
ChannelCue/
├── server.ts              # NestJS HTTP server (Node.js 26)
├── src/
│   ├── app.ts             # router API + phục vụ UI
│   ├── store.ts           # trạng thái Social trong PostgreSQL
│   ├── accounts.ts        # quản lý nhiều tài khoản / nền tảng
│   ├── ops.ts             # đọc & merge manifest ops/*.json
│   ├── executor.ts        # dựng request, chạy, cập nhật cookie jar
│   ├── proxy.ts           # proxy HTTP/HTTPS (CONNECT) tự viết, 0 dependency
│   ├── runner.ts          # chạy 1 op và lưu lịch sử vào cc_runs
│   └── jobs.ts            # hàng đợi, chạy hàng loạt, hẹn giờ
├── ops/                   # manifest tính năng từng nền tảng (facebook.json, tiktok.json, zalo.json)
├── public/                # HTML, CSS và TypeScript của dashboard
├── apps/                  # Kênh Chat và Dựng video
├── tsconfig.json          # build NestJS sang dist/
└── data/                  # media, hồ sơ Chrome và dữ liệu nhập từ bản cũ
```

Yêu cầu Node.js 26.x, dependency npm và PostgreSQL.

## 2. Chạy app

```bash
cd ChannelCue
npm run build
npm start
# → http://127.0.0.1:8788
```

Đổi sang cổng 8792 bằng PowerShell: `$env:PORT=8792; npm start`. Trên macOS/Linux: `PORT=8792 npm start`. Server lắng nghe trên `127.0.0.1`.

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

## 3. Extension Chrome

Tải gói phát hành upstream ở mục **Tải extension Chrome** và giải nén để nạp vào Chrome.

Tính năng extension:

- **Đồng bộ phiên**: đọc cookie qua `chrome.cookies` (không đọc mật khẩu), gửi về `127.0.0.1:8788`.
- **Đồng bộ tất cả nền tảng** đang đăng nhập trong 1 lần bấm.
- **Ghi request → tạo op**: bật *Bắt đầu ghi*, thao tác trên web (đăng bài, gửi tin…), popup liệt kê request bắt được kèm nút *Lưu thành op*. Request được chuyển thành manifest có placeholder `{{param}}` để chạy lại.
- **Chạy trong trang** (`RUN_FETCH`): thực thi request bằng `fetch` của chính trang với `credentials: include`, dùng khi endpoint chặn request từ IP server.
- Cài đặt server URL ở trang *Cài đặt extension*.

> Extension **không** chạy nền tự động đăng bài. Mọi thao tác ghi (đăng/gửi) do bạn chủ động bấm.

## 4. Viết thêm tính năng (manifest op)

Mỗi nền tảng là 1 file `ops/<platform>.json`. Thêm op = thêm object vào mảng `ops`:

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

Ngoài manifest tĩnh, mọi op lưu qua extension recorder được ghi vào PostgreSQL (`customOps`) và hiện trong UI với badge **Captured**.

## 5. Proxy / nhiều IP

Mỗi tài khoản có trường `proxy` dạng `http://user:pass@host:port` (hỗ trợ cả `https://` proxy qua CONNECT). Đã kiểm thử với proxy HTTP và HTTPS. Không hỗ trợ SOCKS5.

## 6. Bảo mật & pháp lý

- Cookie = quyền truy cập tài khoản. Thông tin phiên trong PostgreSQL, bản sao lưu và dữ liệu cũ cần được bảo vệ bằng quyền truy cập phù hợp.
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

`npm test` kiểm tra kiểu, build cả ba phần và chạy các ca kiểm tra cục bộ. Kiểm tra kiểu bao phủ các mô-đun tiện ích, phần truy cập PostgreSQL của Social, widget chat và backend Dựng video. Router Social, các module Kênh Chat còn lại và giao diện cũ được biên dịch với `noCheck` trong lần chuyển đổi này. Remotion tiếp tục dùng các tệp TypeScript hiện có.

Khi sửa mã, chạy `npm run build` để tạo lại các tệp chạy. Lệnh `npm run dev` theo dõi đầu ra đã build. Các URL JavaScript trong HTML vẫn trỏ tới tệp đã biên dịch. Repo dùng gói JavaScript đóng sẵn của giao diện nghiên cứu Dựng video.

## 9. Hạn chế đã biết

- Đăng nhập trực tiếp cần máy có GUI (mở được cửa sổ Chrome); chạy server không màn hình thì dùng extension hoặc dán cookie.
- Profile Chrome chỉ mở được 1 phiên tại một thời điểm — đang chạy job của kênh đó thì không mở lại profile đó được (app tự fallback sang context tạm).
- Endpoint các op GraphQL của Facebook/TikTok phụ thuộc `doc_id` lấy từ recorder; khi nền tảng đổi doc_id, op cần cập nhật.
- Hàng đợi chạy trong process server: tắt app là dừng.
- Chưa có UI quản lý phiên bản op / rollback.
## Tải extension Chrome

1. Tải extension: **[revidapi-social-extension.zip](https://github.com/Revidapi-com/revidapi-social/releases/latest/download/revidapi-social-extension.zip)** (bấm là tải về).
2. Giải nén ra một thư mục.
3. Mở `chrome://extensions`, bật **Developer mode**.
4. Bấm **Load unpacked**, chọn thư mục vừa giải nén.

## Giấy phép

[PolyForm Noncommercial 1.0.0](LICENSE): được clone, sửa, dùng cho cá nhân, học tập, nghiên cứu, tổ chức phi lợi nhuận.
**Không được dùng vào mục đích thương mại** (bán lại, dịch vụ thu phí, dùng trong doanh nghiệp kiếm lời). Cần bản thương mại, liên hệ revidapi.com.
