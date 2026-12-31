# Một app, nhiều lĩnh vực: bài viết và video đúng ngành

> Trạng thái: đã duyệt 31/12/2026. Nút ở đầu trang và để bot đợt sau đã được chủ shop xác nhận.

**Mục đích.** Chủ shop làm hai lĩnh vực, du lịch (tour của mình) và thời trang (affiliate), mỗi lĩnh vực có kênh Facebook và TikTok riêng. Bài và video phải đúng ngành, không lẫn thông tin, không đăng nhầm kênh. Tất cả trong một app, một cổng.

**Hiện trạng.**

- Cả app chỉ có một hồ sơ, một bảng giá, một kho ý tưởng, một danh sách đối thủ, một bộ bài mẫu và một lịch Page.
- Hồ sơ trên máy đang trống nên AI viết chung chung, và không trang nào báo điều đó.
- Prompt viết bài đã kèm bảng giá tour. Prompt viết kịch bản video thì chưa.
- Prompt dựng cuối (`buildEditPrompt`) coi mọi video là quảng cáo bán hàng.
- Link sản phẩm (Shopee, TikTok Shop, Lazada, Tiki) hiện chỉ dùng được ở Video Studio. Trang Viết bài chỉ nhận chủ đề.

## Đã chốt

Chủ shop trả lời:

- Một app, một cổng, nhiều lĩnh vực.
- Mỗi Page chỉ thuộc một lĩnh vực.
- Thời trang là affiliate.
- Một khung prompt chung, thông tin lấy từ hồ sơ. Không viết mẫu riêng cho từng ngành.

Lấy theo đề xuất, chủ shop chưa trả lời, **cần xác nhận khi duyệt**:

- Chọn lĩnh vực bằng một nút ở đầu trang, cả app theo nút đó.
- Chatbot để đợt sau, vẫn chỉ phục vụ du lịch.

## Các hướng

Chọn lĩnh vực:

- **A. Nút ở đầu trang (đề xuất).** Đổi một lần, các màn nội dung đổi theo. Ít nhầm. Phải để ý đang đứng ở lĩnh vực nào.
- B. Ô chọn ở từng bài. Linh hoạt, thêm một ô ở mọi màn, dễ quên.
- C. Suy ra từ Page. Không cần chọn, nhưng ý tưởng và video thường có trước khi chọn Page.

Tách dữ liệu:

- **Gắn mã lĩnh vực vào từng bản ghi (chọn).** Lịch và Chờ duyệt vẫn xem chung được.
- Mỗi lĩnh vực một DB hoặc một bản app. Đã chạy thử được hai bản, chủ shop không chọn vì phải mở và duyệt hai nơi.

## Thiết kế

### 1. Lĩnh vực

- Một lĩnh vực gồm: mã, tên, hồ sơ, mô tả shop (`brief`), ghi nhớ cho phép dùng với khách, giọng xưng hô, các Page và tài khoản TikTok. Đây là đủ mọi thứ `context()` đang đọc.
- Lĩnh vực đầu tiên là "Du lịch" và là **mặc định**. Dữ liệu cũ không có mã thì tính là của lĩnh vực mặc định, không ghi lại dữ liệu cũ. Hồ sơ hiện tại giữ nguyên chỗ lưu.
- Thêm và đổi tên ở trang Hồ sơ doanh nghiệp. Chỉ xoá được lĩnh vực không còn Page, bài hay video. Không xoá được lĩnh vực mặc định.

### 2. Chọn lĩnh vực

- Nút chọn nằm trên thanh đầu trang, chỉ hiện khi có từ hai lĩnh vực. Trình duyệt nhớ lựa chọn.
- Giao diện gửi mã kèm mọi request, gắn ở `createHttp` dùng chung. Không có mã thì dùng mặc định; mã không tồn tại thì báo lỗi, không âm thầm dùng mặc định.
- Backend giữ lĩnh vực đang dùng bằng `AsyncLocalStorage`, cách repo đã dùng ở `ai-trace` và `db.ts`. `readBusinessProfile()`, `context()`, `tourPriceBlock()`, `favoritePosts()` tự đọc theo đó nên nơi gọi không phải đổi.
- Lĩnh vực được chốt lúc bấm. Đổi nút khi AI đang viết không làm bài chuyển lĩnh vực.
- Việc chạy nền không có request: lấy mã từ chính bản ghi (ý tưởng, bài, phiên hội đồng, dự án video) rồi chạy trong lĩnh vực đó.

### 3. Tách và dùng chung

| Màn | Cách làm |
| --- | --- |
| Hồ sơ, Viết bài, Ý tưởng, Đối thủ, Video Studio | Chỉ hiện của lĩnh vực đang chọn |
| Lịch tự động của Page | Mỗi lĩnh vực một lịch, một Page |
| Chờ duyệt, Lịch đăng | Xem chung, mỗi bài có nhãn lĩnh vực, có bộ lọc |
| Hội đồng AI | Theo lĩnh vực của ý tưởng |
| Tài khoản AI, giọng clone, hàng đợi, cài đặt | Dùng chung |
| Chatbot, Hộp thư, CRM, chăm khách, Trợ lý AI tự chạy | Giữ như cũ, thuộc lĩnh vực mặc định |

- Ý tưởng lấy từ câu hỏi của khách và câu bot chưa trả lời được chỉ dùng cho lĩnh vực mặc định, vì bot chỉ phục vụ lĩnh vực đó.
- Bảng giá tour chỉ thuộc lĩnh vực mặc định. Bài thời trang không nhận bảng và không bị kiểm theo bảng.

### 4. Chặn đăng nhầm

- Page mới phải gán lĩnh vực mới chọn được để đăng. Page đang có thuộc lĩnh vực mặc định.
- Ô chọn nơi đăng chỉ hiện Page của lĩnh vực của bài. Server kiểm lại khi tạo, sửa, duyệt và ngay trước khi đăng; sai lĩnh vực thì từ chối và nói rõ Page nào.
- Đổi lĩnh vực của Page đang có bài chờ đăng thì từ chối, kèm số bài còn chờ.
- TikTok vẫn đăng tay. Màn Chờ duyệt ghi rõ tên tài khoản TikTok của lĩnh vực đó.
- Nhóm Facebook và trang cá nhân không bị ràng buộc. Riêng bài đăng vào nhóm dưới tên một Page thì Page đó phải cùng lĩnh vực với bài.
- Kênh Chat có đường lên lịch và đăng riêng (`post-scheduler`, `post-channels`), luôn viết theo lĩnh vực mặc định. Đường này chỉ được đăng lên Page của lĩnh vực mặc định.
- Bài nhập từ Google Sheet và bài đăng lại định kỳ đi qua cùng chỗ kiểm. Bài từ Sheet lấy lĩnh vực theo Page; bài đăng lại giữ lĩnh vực của bài gốc.
- Page của lĩnh vực khác lỡ được nối vào bot: bot lưu tin nhưng không tự trả lời, để không báo giá tour cho khách thời trang.

### 5. Nhắc khi hồ sơ trống

- Hiện ở đầu khung "Viết bài bằng AI" và đầu tab "Tạo video", theo lĩnh vực đang chọn.
- Chữ: "AI chưa biết lĩnh vực này bán gì nên dễ viết chung chung." Kèm nút "Điền hồ sơ".
- Đang tải hoặc tải lỗi thì không hiện. Không chặn thao tác nào. Điền xong quay lại thì tự mất, kể cả ở Video Studio vốn được giữ mounted.
- Một thành phần dùng chung, đọc `GET /api/business` đã có.

### 6. Kịch bản video đọc bảng giá tour

- `create/script` thêm `tourPriceBlock()` ngay sau `shopProfile()`, cho cả ba loại video. Không có bảng thì prompt như cũ.
- Bước chia cảnh, dựng và kịch bản theo link sản phẩm không nhận bảng.

### 7. Bước dựng cuối bám kịch bản, không ép mua

Sửa ba chỗ trong `buildEditPrompt`:

| Đang ghi | Đổi thành |
| --- | --- |
| "MỘT video quảng cáo hoàn chỉnh … để người xem hiểu nhanh vì sao nên mua" | "MỘT video ngắn hoàn chỉnh … để người xem nắm ngay ý chính của kịch bản đã duyệt" |
| "tự nhiên như người bán hàng, khớp từng cảnh; lời kêu gọi mua ở cuối" | "tự nhiên như đang nói với người xem, khớp từng cảnh; kết bằng CTA đã duyệt, không có CTA thì không tự thêm lời mời mua" |
| "cảm xúc khi mặc hoặc dùng, và lời mời mua" | "cảm xúc khi mặc hoặc dùng, và CTA đã duyệt" |

Giữ nguyên nhịp hình, kiểu chữ nhấn, giọng đọc và các điều cấm bịa.

## Không làm đợt này

- Bot, tài liệu và CRM riêng cho từng lĩnh vực.
- Viết bài từ link sản phẩm. Thời trang dùng link ở Video Studio; bài viết thì dán tên và mô tả sản phẩm vào ô chủ đề. Link affiliate đặt ở "Bình luận đầu" đã có.
- Tự đăng TikTok.
- Mẫu viết sẵn cho từng ngành, đổi 4 góc kịch bản của link sản phẩm.
- Đổi giọng và nhạc của clip do AI video tự làm tiếng.
- Tự điền hồ sơ thay chủ shop.

## Thứ tự làm

1. Lĩnh vực, hồ sơ theo lĩnh vực, nút chọn, dòng nhắc (mục 1, 2, 5).
2. Gán Page và chặn đăng nhầm (mục 4).
3. Ý tưởng, đối thủ, bài mẫu, lịch Page, hội đồng, nhãn ở Chờ duyệt và Lịch (mục 3).
4. Video Studio theo lĩnh vực, bảng giá trong kịch bản, chữ ở bước dựng cuối (mục 3, 6, 7).

Mỗi bước chạy được riêng. Chưa xong bước 2 và 3 thì chưa thêm lĩnh vực thứ hai trên dữ liệu thật.

## Kiểm tra

1. Dữ liệu cũ, một lĩnh vực: màn hình và prompt như trước khi sửa.
2. Hai lĩnh vực: prompt thời trang không chứa hồ sơ, bảng giá, ghi nhớ hay bài mẫu của du lịch, và ngược lại. Dùng AI giả, chạy hai request cùng lúc.
3. Đổi nút khi AI đang viết: bài vẫn thuộc lĩnh vực lúc bấm.
4. Lịch Page và hội đồng chạy nền dùng đúng lĩnh vực của ý tưởng.
5. Bài thời trang nhắm Page du lịch bị từ chối ở cả bốn chỗ: tạo, sửa, duyệt, trước khi đăng. Đăng vào nhóm dưới tên Page khác lĩnh vực cũng bị từ chối. Lịch của Kênh Chat không đăng lên Page thời trang.
6. Mã lĩnh vực lạ trả lỗi.
7. `create/script` có và không có bảng giá. `buildEditPrompt` không còn chữ ép mua, vẫn có CTA đã duyệt.
8. Dòng nhắc: trống thì hiện, có ngành thì ẩn, lỗi thì ẩn, điền xong thì mất.
9. Build dashboard từ bản cài sạch, xem trên màn hẹp và rộng.
10. Chủ shop điền hai hồ sơ, tạo thử 3 bài và 1 video mỗi lĩnh vực.

## Phụ thuộc

- Phần bảng giá tour (`tour-prices.mts`, `public-api.mts`, `post-scheduler.mts`) đang được sửa ở phiên khác, chưa commit. Chốt phần đó trước khi bắt đầu.
- Phần gộp cách dùng ảnh của Video Studio cũng chưa commit; bước 4 sửa cùng tệp.

## Để người làm quyết

Tên trường, tên header, tách tệp. Cột mới cho `video_projects` cần một migration; bản ghi Social là JSON nên không cần.
