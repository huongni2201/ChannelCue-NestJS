# Tab "Phân tích" — TikTok (nhập CSV) + Facebook Page (Graph API)

Ngày: 2026-11-25 · Trạng thái: **nháp, chờ duyệt**

## 1. Mục đích

Một nơi trong dashboard để xem kênh đang đi lên hay đi xuống, bài nào kéo view, khi nào follower online.
TikTok không có API phù hợp, nên **app tự mở trình duyệt** (hồ sơ Chrome đã đăng nhập của tài khoản TikTok), vào TikTok Studio → Analytics, bấm xuất CSV, đọc file, ghi vào DB, rồi **xoá file đã tải về**. Người dùng không phải tự thêm file. Facebook Page thì lấy thẳng qua Graph API, vì chat-hub đã có Page Access Token.

**Không làm (bản đầu):** so sánh nhiều kênh đối thủ, AI tự viết nhận xét, báo cáo PDF, cho người dùng tự kéo thả file (có thể thêm sau nếu cần).

## 2. TikTok xuất ra những file nào (đã xuất thử thật, kênh `@may.phoidonu`, 60 ngày)

Đường dẫn: TikTok Studio → Analytics → (Overview | Content | Viewers | Followers) → **Download data** → chọn **CSV**.
Mỗi lần tải được **một file .zip** chứa các CSV dưới đây. File mã hoá UTF-8 có BOM, mọi giá trị đều nằm trong ngoặc kép.

| Zip | CSV bên trong | Cột | Ghi chú |
|---|---|---|---|
| `Overview_<from>_<id>_<user>.zip` | `Overview.csv` | Date, Video Views, Profile Views, Likes, Comments, Shares | 1 dòng/ngày |
| `Content_<user>.zip` | `Content.csv` | Time, Video title, Video link, Post time, Total likes, Total comments, Total shares, Total views | **Ảnh chụp tại thời điểm xuất** (tổng tích luỹ, không theo ngày). Chỉ có video được đăng trong khoảng ngày đã chọn |
| `Viewers_<user>.zip` | `Viewers.csv` | Date, Total Viewers, New Viewers, Returning Viewers | |
| `Followers_<user>.zip` | `FollowerHistory.csv` | Date, Followers, Difference in followers from previous day | |
| | `FollowerActivity.csv` | Date, Hour, Active followers | 7 ngày × 24 giờ |
| | `FollowerGender.csv` | Gender, Distribution | Tỉ lệ 0–1 |
| | `FollowerTopTerritories.csv` | Top territories, Distribution | Mã nước ISO-2 + "Others" |

**Các điểm bất thường phải xử lý khi đọc file:**
- Cột ngày **không có năm** ("November 25"). Lấy năm theo ngày xuất file. Nếu tháng của dòng lớn hơn tháng xuất thì đó là năm trước.
- Có ô ghi chữ `"undefined"` (Followers, Total Viewers ở những ngày chưa có dữ liệu) → lưu là NULL, không lưu 0.
- `Post time` cũng không có năm và chỉ chính xác đến ngày.
- Mã video lấy từ `Video link` (`/video/<id>`), dùng làm khoá.
- Tên file và tên cột **luôn là tiếng Anh**, kể cả khi tài khoản để Tiếng Việt. Chỉ có ô ngày bị dịch, xem mục "Nhận diện 2 ngôn ngữ".

**Affiliate:** tài khoản này **chưa tham gia chương trình kiếm tiền nào** (Rewards = $0, "You haven't joined any programs yet"), nên **chưa có file affiliate thật** để xem cột. Đơn affiliate nằm ở TikTok Shop Affiliate Center, là một trang khác và một kiểu file khác. → Để thành **giai đoạn 3**, chỉ làm khi có file mẫu thật. Không đoán trước cột.

## 3. Facebook Page

Đã đọc tài liệu Meta (25/11/2026). Chi tiết kỹ thuật nằm ở plan giai đoạn 2; điểm chính:

- **Token và danh sách Page** nằm trong `facebook.pages` của cấu hình chat-hub (file `apps/chat-hub/data/cau-hinh.json`, thư mục có thể đổi bằng `KENH_DATA`). **Hiện chưa có Page nào được nối** (`pages: []`), nên chưa thể chạy thử thật. Máy chủ chính đọc file này (chỉ đọc), không bao giờ trả token ra giao diện.
- Quyền token: **`read_insights`** và **`pages_read_engagement`**, token của người có quyền ANALYZE trên Page. Thiếu `read_insights` thì Graph trả dữ liệu rỗng chứ không báo lỗi → phải báo "thiếu quyền", không hiện số 0. Page dưới 100 lượt thích không có Insights. Mỗi lần gọi `since`/`until` tối đa 90 ngày, dữ liệu giữ 2 năm.
- Metric cấp Page (theo ngày, `period=day`): `page_media_view` (thay `page_impressions`), `page_total_media_view_unique` (thay `page_impressions_unique`), `page_post_engagements`, `page_follows`, `page_daily_follows_unique`, `page_daily_unfollows_unique`, `page_video_views`. **Không dùng** các metric đã gỡ: `page_impressions*`, `page_fans`, `page_fan_adds*`, `page_engaged_users`, `page_consumptions`. Các trang tài liệu của Meta còn mâu thuẫn nhau ở vài metric, nên metric nào Graph trả lỗi `100` thì bỏ qua và ghi cảnh báo, không làm hỏng cả lần lấy.
- Bài viết: `/{page-id}/posts` với `id,message,created_time,permalink_url,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)` (hai trường reactions/comments chưa thấy trong trang tài liệu đã đọc, kiểm lại bằng lần chạy thật). Lượt xem từng bài: `/{post-id}/insights?metric=post_media_view` (chỉ có `lifetime`), chỉ lấy cho 25 bài mới nhất.
- Có nút "Lấy số liệu ngay" và tự lấy lại mỗi ngày một lần. Lưu vào cùng các bảng `an_*` với `platform = 'facebook'`, `account` = Page id, để vẽ được xu hướng cả những ngày Graph không còn trả về.

## 4. Các cách làm (đã cân nhắc)

| Cách | Ưu | Nhược |
|---|---|---|
| **A. Playwright ở server bấm "Download data" (chọn)** | Dùng lại `openSession()` trong [browser.ts](../../../src/social/browser.ts) (hồ sơ Chrome + cookie của tài khoản TikTok đã có trong Tài khoản). Playwright bắt được sự kiện `download`, đọc file trong bộ nhớ rồi xoá ngay. Chạy được theo lịch, không cần mở tab | Phụ thuộc vào giao diện TikTok Studio (selector có thể đổi) |
| B. Extension Chrome bấm trong tab thật của người dùng | Dùng đúng phiên Chrome đang mở | File rơi vào thư mục Downloads của người dùng; extension không xoá được file trên ổ đĩa; người dùng phải mở sẵn tab |
| C. Gọi thẳng API nội bộ của TikTok Studio | Không phụ thuộc nút bấm | Cần chữ ký X-Bogus, dễ vỡ, rủi ro khoá tài khoản — loại |

**Chọn A.** Sau mỗi lần lấy, dữ liệu được lưu vào Postgres. Lý do: TikTok chỉ cho xem tối đa 60 ngày theo ngày, và Content chỉ là ảnh chụp tại thời điểm xuất, nên phải lưu lại thì mới thấy được xu hướng. File tải về chỉ là trung gian và bị xoá ngay.

## 5. Thiết kế

### Luồng dữ liệu

```mermaid
flowchart LR
  T[Lịch mỗi ngày / nút Lấy số liệu] --> J[Việc trong hàng đợi: tiktok.analytics.sync]
  J -- openSession tài khoản TikTok --> B[Chrome ẩn: TikTok Studio Analytics]
  B -- 4 lần Download data CSV --> Z[.zip trong thư mục tạm]
  Z -- giải nén trong bộ nhớ, nhận diện theo header --> S[Server]
  S -- upsert --> DB[(Postgres: an_*)]
  Z -. finally: xoá .zip + download.delete .-> X[Không còn file]
  UI[Tab Phân tích] -- GET /api/analytics/... --> DB
  CH[chat-hub: facebook.pages token] -- Graph v27 --> F[Lấy insights FB mỗi ngày / khi bấm làm mới]
  F -- upsert --> DB
  UI -- GET /api/analytics/... --> DB
```

### Bảng dữ liệu (migration `NNN-analytics.sql`)

```sql
an_daily(platform text, account text, day date, metric text, value bigint, PRIMARY KEY(platform, account, day, metric))
an_post_snapshot(platform text, account text, post_id text, taken_on date, title text, url text, posted_on date,
                 views bigint, likes bigint, comments bigint, shares bigint, PRIMARY KEY(platform, account, post_id, taken_on))
an_breakdown(platform text, account text, taken_on date, kind text, key text, value numeric,
             PRIMARY KEY(platform, account, taken_on, kind, key))   -- gender / territory / active_hour
an_import(id serial, platform text, account text, file_name text, rows int, imported_at timestamptz default now())
```

- `account` = **id tài khoản của app** (`account.id`), không phải handle TikTok, để khỏi phải đoán handle từ tên file.
- `metric` cho TikTok: `views, profile_views, likes, comments, shares, viewers, new_viewers, returning_viewers, followers, followers_delta`. Facebook dùng cùng bảng với tên metric riêng.

### Tự lấy file bằng trình duyệt (`src/social/tiktok-analytics.ts`)

Với mỗi tài khoản TikTok có cookie đăng nhập:
1. `openSession(account, { headless: true })`. Nếu chưa đăng nhập (bị chuyển sang `/login`) → dừng, báo "Đăng nhập lại TikTok ở mục Tài khoản".
2. Lần lượt mở 4 trang: `/tiktokstudio/analytics`, `/analytics/content`, `/analytics/viewers`, `/analytics/followers`, có tham số `?dateRange={"type":"fixed","pastDay":60}`.
3. Bấm nút **Download data / Tải dữ liệu về** → chọn radio **CSV** → bấm **Download / Tải về**, bọc trong `page.waitForEvent("download")`. Xem mục "Nhận diện 2 ngôn ngữ" ngay dưới đây.
4. `download.path()` → đọc buffer → **`finally { await download.delete(); fs.rm(path) }`**. Dù đọc lỗi hay thành công, file vẫn bị xoá. Khi phiên đóng, Playwright cũng tự dọn thư mục tải tạm; đây là lớp bảo vệ thứ hai.
5. Mỗi trang chờ ngẫu nhiên vài giây, theo nhịp `RATE_LIMITS.read` trong [tiktok.ts](../../../src/platforms/tiktok.ts). Tối đa một lần đồng bộ mỗi 6 giờ cho mỗi tài khoản.
6. Ghi kết quả vào `an_import` (ok/lỗi, số dòng). Nếu lỗi do selector thì chụp màn hình bằng `session.shot()` để dễ sửa.

Chạy qua hàng đợi việc hiện có (`src/queue`) để có trạng thái, thử lại và không chạy trùng hồ sơ (`lockProfile`). Có hai cách kích hoạt: nút **Lấy số liệu ngay** trên tab, và lịch mỗi ngày một lần.

### Nhận diện 2 ngôn ngữ (Anh + Việt) — đã kiểm bằng file thật

Ngày 25/11/2026 đã chuyển tài khoản TikTok sang Tiếng Việt, xuất đủ 4 file, rồi đổi lại English (US). So sánh với bản tiếng Anh thì:

| Phần | Tiếng Anh | Tiếng Việt | Có đổi không |
|---|---|---|---|
| Tên file zip | `Overview_…_<user>.zip`, `Content_<user>.zip`, `Viewers_<user>.zip`, `Followers_<user>.zip` | giống hệt | **không** |
| Tên CSV trong zip | `Overview.csv`, `Content.csv`, `Viewers.csv`, `FollowerHistory.csv`, `FollowerActivity.csv`, `FollowerGender.csv`, `FollowerTopTerritories.csv` | giống hệt | **không** |
| Dòng tiêu đề cột | `Date`, `Video Views`, … (xem mục 2) | giống hệt, vẫn tiếng Anh | **không** |
| Giá trị số, `undefined`, giới tính (`Male/Female/Other`), mã nước | | giống hệt | **không** |
| **Ô ngày** (`Date`, `Time`, `Post time`) | `November 25` | `25 tháng Mười Một` | **có** |
| Nút trên trang | `Download data` → `CSV` → `Download` | `Tải dữ liệu về` → `CSV` → `Tải về` | **có** |
| Tiêu đề hộp thoại | `Download Overview data` | `Tải về dữ liệu Tổng quan` | có (không cần dùng) |

Kết luận: **chỉ có 2 chỗ cần làm song ngữ là ô ngày và nút bấm.** Không cần bảng bí danh cho tên cột. Tên file và tên cột dùng nguyên văn tiếng Anh làm khoá. Nếu sau này TikTok đổi tên cột thì báo lỗi rõ ràng ("cột lạ: …"), không đoán.

Cách làm:

1. **Mở phiên bằng `locale: "en-US"`.** Thêm tham số `locale` vào `openSession` (mặc định vẫn `vi-VN`). Lưu ý: ngôn ngữ của TikTok là **cài đặt của tài khoản**, không theo trình duyệt (thêm `?lang=vi-VN` vào link không đổi được gì). Vì vậy bước này chỉ giảm rủi ro, không thay được bước 2 và 3.
2. **Nút bấm, tìm theo cả hai thứ tiếng:**
   - Mở hộp thoại: `/^(Download data|Tải dữ liệu về)$/`
   - Chọn định dạng: radio `value="CSV"`. Giá trị này không bị dịch, dùng làm chính.
   - Tải: nút `/^(Download|Tải về)$/` **nằm trong hộp thoại** (để không bấm nhầm vào nút mở hộp thoại).
   - Mất đăng nhập: kiểm theo URL `/login`, không theo chữ.
3. **Đọc ngày, cả hai thứ tiếng:**
   - Tiếng Anh: `^(January|…|December) (\d{1,2})$`
   - Tiếng Việt: `^(\d{1,2}) tháng (Một|Hai|Ba|Tư|Năm|Sáu|Bảy|Tám|Chín|Mười|Mười Một|Mười Hai)$`. **So khớp tên dài trước** (`Mười Một`, `Mười Hai` đứng trước `Mười`). Đã thấy thật: `Chín`, `Mười`, `Mười Một`. Các tên tháng còn lại theo cách viết chuẩn và sẽ được xác nhận dần khi có dữ liệu thật.
   - Dự phòng: `25/11` và `11/25` → nếu không chắc là kiểu nào thì báo lỗi, không đoán.
   - Năm: suy theo ngày xuất (mục 2). Gặp ô ngày không đọc được → báo lỗi cả file, không lưu.
4. Giá trị ô: `undefined`, `--` và ô trống → NULL. Tỉ lệ (`Distribution`) là số thập phân 0–1.

**Test:** 2 bộ CSV thật, tiếng Anh và tiếng Việt, cùng 60 ngày của cùng một kênh. Đã đối chiếu: số liệu `Overview.csv` của hai bộ khớp nhau từng dòng. Test phải chứng minh hai bộ đọc ra **cùng một kết quả** (cùng ngày và cùng số). Bỏ tiêu đề video trước khi đưa vào `test/fixtures/`.

### Nhận diện file
Dựa vào dòng header (bỏ BOM trước) → loại file. Zip được giải nén trong bộ nhớ, không ghi CSV ra đĩa. Nếu repo đã có thư viện zip thì dùng, không có thì tự đọc định dạng zip (kiểu stored/deflate) bằng `zlib` có sẵn. Từ chối file zip lớn hơn 5 MB.

### Giao diện

Thêm hub mới **"Phân tích"** (icon 📊) vào `HUBS` trong [nav.ts](../../../apps/dashboard/web/src/nav.ts), gồm 2 tab: `an-tiktok` "TikTok", `an-facebook` "Facebook". Đăng ký trong [registry.tsx](../../../apps/dashboard/web/src/tabs/registry.tsx). Thư mục mới: `apps/dashboard/web/src/tabs/analytics/`.

Mỗi tab, từ trên xuống:
1. **Thanh lọc**: chọn tài khoản/Page · khoảng ngày (7 / 28 / 60 / 90 / tất cả) · nút **Lấy số liệu ngay** (TikTok: tạo việc đồng bộ; FB: gọi Graph) · dòng nhỏ "Cập nhật lúc … · tự lấy lại mỗi ngày", hoặc báo lỗi của lần chạy cuối.
2. **Dãy KPI** (stat tile): View · Tim · Bình luận · Chia sẻ · Follower. Mỗi ô có thêm % thay đổi so với kỳ trước và một sparkline.
3. **Biểu đồ đường** View theo ngày (một đường), rê chuột hiện số.
4. **Biểu đồ cột chồng**: Người xem mới / quay lại theo ngày.
5. **Bảng top bài**: tiêu đề · ngày đăng · view · tim · bình luận · share · **tỉ lệ tương tác** = (tim+bình luận+share)/view. Sắp xếp được, bấm mở link.
6. **Bản đồ nhiệt giờ online** (7 ngày × 24 giờ), lấy từ FollowerActivity, để chọn giờ đăng. Có thể nối sang Lịch đăng sau.
7. **Khán giả**: thanh ngang theo quốc gia + giới tính.

Biểu đồ: dashboard chưa có thư viện vẽ. **Tự vẽ bằng SVG** (line, cột chồng, heatmap, thanh ngang) trong `analytics/charts.tsx`. Bộ cài là một file `index.html` duy nhất (vite-plugin-singlefile) nên không thêm Chart.js/Recharts.

Facebook dùng cùng bố cục. Riêng mục 4 thay bằng "Tương tác theo loại" (reaction / bình luận / share), mục 6–7 ẩn nếu Graph không trả dữ liệu.

## 6. Giai đoạn

1. **TikTok tự đồng bộ**: bộ đọc zip/CSV + bảng DB + việc Playwright tải và xoá file + tab TikTok (KPI, line, cột chồng, top bài, heatmap, khán giả). Test bộ đọc bằng 7 CSV mẫu thật đã xuất (bỏ tiêu đề video trước khi đưa vào `test/fixtures/`). Test riêng rằng file tạm bị xoá cả khi đọc lỗi.
2. **Facebook Graph**: kiểm tra quyền token → lấy insights + bài viết → tab Facebook.
3. **Affiliate TikTok Shop**: khi tài khoản có tham gia affiliate → làm cùng cách tự động (mở Affiliate Center, xuất đơn, đọc, xoá), thêm bảng `an_order`, tab con "Affiliate" (doanh thu, hoa hồng, top sản phẩm, đơn theo video).

## 7. Để người làm tự quyết
Tên component, cách chia file con, mảng màu của biểu đồ (dùng các token đã có trong `index.css`), câu chữ khi chưa có dữ liệu.
