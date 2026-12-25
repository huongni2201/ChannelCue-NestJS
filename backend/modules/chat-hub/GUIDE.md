# ChannelCue · Kênh Chat — chatbot AI cho Zalo, Fanpage, Telegram

## Chạy bản ChannelCue

Kênh Chat chạy cùng dashboard ChannelCue (`npm start` ở thư mục gốc); các bảng được tạo tự động bằng migration.

Kênh Chat không còn chạy độc lập: nó chạy trong cùng tiến trình ChannelCue. Ở thư mục gốc tạo `.env` (đặt `KENH_DATA` nếu muốn đổi thư mục dữ liệu, `CHANNELCUE_DB` nếu muốn đổi file SQLite), chạy `npm ci`, `npm run build` rồi `npm start` bằng Node.js 26.x. Trang quản trị tại `http://127.0.0.1:8788/chat-hub/`. Đối với cài đặt dùng dịch vụ hệ thống, sử dụng gói mã ChannelCue đã cập nhật và đặt `.env` trong thư mục làm việc của dịch vụ.

## Địa chỉ webhook

Bot tự mở một địa chỉ HTTPS miễn phí `xxx.trycloudflare.com` cho webhook. Địa chỉ này **đổi mỗi lần khởi động lại**,
nên với Zalo OA/Fanpage phải xác thực và dán webhook lại. Zalo cá nhân và Telegram **không cần** HTTPS — chỉ Zalo OA và Fanpage cần.

## Hộp thư chung

Mọi tin của Zalo, Zalo OA, Fanpage, Telegram về **một hộp thư**: lọc chưa đọc, tìm theo tên/nội dung.
- Bấm **Tôi trả lời** (hoặc gửi một tin từ hộp thư) → bot nghỉ cuộc đó 2 giờ, rồi tự trả lại.
- Nhân viên trả lời thẳng trên điện thoại (Zalo, Meta Business Suite) cũng được nhận ra → bot tự im.
- Fanpage: mọi tin Trang gửi mà không phải do ChannelCue gửi (hộp thư Trang, bot/app khác, tin trả lời tự động của Meta) đều làm bot nghỉ cuộc đó 2 giờ. Riêng tin tự động của Meta (trả lời tức thì, vắng mặt) tới trong 5 giây sau khi khách mở cuộc chat thì không làm bot im; hộp thư ghi là "tự động Meta".
- Lịch sử giữ 90 ngày.

### Chia khách cho nhân viên

Mục **👥 Nhân viên**: thêm tên người phụ trách để giao cuộc chat. Không có đăng nhập hay phân quyền: ai mở được app trên máy này đều dùng được mọi thứ.
- Bật **Tự chia khách mới** → khách mới vào người ít việc nhất (24 giờ qua); khách cũ nhắn lại vẫn về người cũ.
- Tắt tự chia → cuộc nằm ở **Chưa giao**.
- Đổi người phụ trách bằng ô chọn trên đầu cuộc chat. Xoá nhân viên → cuộc của họ về Chưa giao.
- Bật **Bot im ở cuộc đã giao** nếu muốn khách đã có người phụ trách chỉ do người đó trả lời; cuộc chưa giao bot vẫn trả lời.
- Mục Nhân viên có **Thống kê** (hôm nay / 7 / 30 ngày): mỗi người gửi bao nhiêu tin, cho bao nhiêu khách, trả lời trung bình sau bao lâu, xong bao nhiêu cuộc được giao.

### Thẻ khách, đã xong, ghi chú, câu mẫu

- **Thẻ khách**: trên đầu cuộc chat bấm thẻ để gắn/bỏ (một khách gắn nhiều thẻ). Danh sách hiện thẻ màu, ô **Mọi thẻ** để lọc. Sửa tên, màu, thêm/xoá thẻ ở mục **🏷️ Thẻ & câu mẫu** (xoá thẻ là gỡ khỏi mọi khách).
- **✓ Xong**: cuộc đã xử lý xong rời khỏi danh sách chính (xem ở lọc **Đã xong**); khách nhắn lại thì tự mở lại.
- **Ghi chú nội bộ**: tích ô **Ghi chú** cạnh ô trả lời → tin lưu vào cuộc chat, nền vàng, **khách không nhận được**. Dùng để dặn nhau ("hẹn 3h gọi lại").
- **Câu mẫu**: gõ `/` trong ô trả lời → chọn câu có sẵn (mũi tên + Enter). Sửa danh sách ở mục Thẻ & câu mẫu; nhân viên dùng chung.
- **Tự gắn thẻ**: mỗi thẻ có cột **Từ khoá** (cách nhau dấu phẩy). Khách nhắn có từ đó (không phân biệt dấu) thì cuộc tự được gắn thẻ — vd "giá sỉ, mua buôn" → Khách sỉ; "hoàn tiền, hàng lỗi" → Khiếu nại. Chỉ thêm thẻ, không tự gỡ.
- **Khách chờ lâu**: khách nhắn mà chưa ai trả lời quá 5 phút → nhãn đỏ "chờ X phút" trong danh sách.
- **🔔 Báo tin**: bật ở đầu Hộp thư → có tin mới thì kêu "bíp" và tab trình duyệt hiện số tin chưa đọc (mỗi máy bật riêng).
- Cuộc chat **có thẻ được giữ mãi**; cuộc không thẻ tự dọn sau 90 ngày.

### Danh sách khách hàng & remarketing (chỉ chủ shop)

Mục **👥 Khách hàng** gom mọi khách từng nhắn (trừ nhóm): tên, SĐT, email, địa chỉ bot tự ghi nhận trong lúc chat, kèm kênh, thẻ, người phụ trách, lần nhắn cuối. Bấm một dòng để mở cuộc chat.

- Lọc theo tên/SĐT (gõ không dấu cũng được), theo thẻ, hoặc tích **Chỉ khách có SĐT**.
- **Xuất CSV** → mở bằng Excel/Google Sheets (đúng tiếng Việt). Dùng để:
  - gửi Zalo ZNS / SMS chăm sóc theo cột SĐT;
  - tải lên **Facebook / Google Ads** làm tệp đối tượng (Custom Audience) theo SĐT hoặc email;
  - gọi lại nhóm "Khách sỉ", "Khiếu nại"… bằng cách lọc thẻ trước khi xuất.
- Chỉ nhắn quảng cáo cho khách đã đồng ý nhận tin. Tệp CSV có số điện thoại khách — đừng gửi lung tung.

## 2. Nạp tài liệu (để bot trả lời đúng giá, đúng chính sách)

Trang quản trị → **Tài liệu** → dán chữ, chọn tệp **PDF** (tới 60 MB) / `.txt/.md/.csv`, hoặc dán link trang web.
PDF được bóc chữ ngay trên máy bạn (không tốn token). PDF chụp ảnh (scan, không bôi đen được chữ) thì không đọc được — dùng bản xuất từ Word/Excel.

Bot **không đọc cả tài liệu mỗi tin**: nó tìm tối đa 3 đoạn khớp nhất với câu hỏi (≤ 2.400 ký tự)
rồi mới gửi cho AI. Tài liệu 500 trang cũng chỉ tốn chừng ấy. Đo thật: tài liệu 41 KB, một câu hỏi
về phí ship tốn ~1.000 token (đưa nguyên tài liệu sẽ tốn ~15.000).

Mẹo tiết kiệm thêm — **Hỏi nhanh** (tab Cách trả lời): câu hay gặp trả lời ngay, 0 token.
```
dia chi|o dau|shop o dau => Shop ở 45 Nguyễn Trãi Q5, mở cửa 8h-21h.
stk|chuyen khoan => Vietcombank 0123456789 - CONG TY ABC.
```

Bấm **Thử bot** để hỏi thử trước khi bật cho khách thật.

**Google Sheet:** cũng ở trang **Tài liệu**, dán link Sheet đã chia sẻ công khai, chọn *Hàng hoá* hoặc *Khách hàng* rồi bấm **Nối và nhập**. App kéo lại mỗi 5 phút.
Khách tạo từ chat không bị xoá theo Sheet. Nếu Sheet bỗng thiếu quá nửa số dòng, app chờ bạn bấm **Đồng ý xoá**.

## 3. Kết nối kênh

### Zalo cá nhân (quét QR)
1. Tab **Kết nối kênh** → tick *Tôi hiểu rủi ro* → **Hiện mã QR**.
2. Điện thoại: Zalo → biểu tượng QR → quét → xác nhận đăng nhập.
3. Trạng thái chuyển **đang chạy** là xong. Khởi động lại bot tự nối lại, không cần quét.

Lưu ý quan trọng:
- Đây là kết nối **không chính thức** (giả lập Zalo Web). Zalo có thể khoá tài khoản → **dùng số Zalo phụ**.
- Mở Zalo Web trên trình duyệt bằng số đó sẽ làm bot ngắt (Zalo chỉ cho một phiên web).
- Trong nhóm: mặc định không trả lời. Bật *Trả lời trong nhóm* và đặt *tên gọi* để bot chỉ trả lời khi được gọi.

### Zalo OA (chính thức, cho doanh nghiệp/hộ kinh doanh)
1. developers.zalo.me → tạo ứng dụng → liên kết Official Account.
2. Lấy **App ID**, **Secret key**; cấp quyền cho OA để lấy **Refresh token**.
3. Dán 3 giá trị vào trang quản trị → **Lưu**. Bot thử lấy token ngay, sai thì báo đỏ trên thẻ Zalo OA kèm cách sửa. Sau đó bot tự làm mới token (token Zalo hết hạn sau ~25 giờ).
   **Secret key** là *Khóa bí mật của ứng dụng* ở developers.zalo.me → ứng dụng → **Thiết lập chung** — không phải *OA Secret Key* ở trang Webhook (hai mã khác nhau, dán nhầm sẽ báo "Secret key sai").
   Không cần điền ô *Official Account Callback Url* — refresh token lấy ở developers.zalo.me → Công cụ → API Explorer → chọn OA Access Token là được. Mỗi refresh token chỉ dùng một lần: dán vào bot rồi thì đừng bấm Reset hay dùng lại.
4. **Xác thực domain** (Zalo không nhận webhook ở domain chưa xác thực): ứng dụng Zalo → *Xác thực domain* → nhập domain của địa chỉ webhook trong trang quản trị (vd `abc-xyz.trycloudflare.com`, hoặc `chat.tenmien.vn` nếu dùng tên miền riêng) → chọn cách **thẻ meta** → copy thẻ → dán vào ô *Thẻ meta xác thực* ở trang quản trị → Lưu → quay lại Zalo bấm *Xác thực* (Zalo có thể trễ vài phút, bấm lại nếu chưa được).
5. Trong ứng dụng Zalo → **Webhook** → dán địa chỉ webhook hiển thị trong trang quản trị, bật sự kiện *user_send_text* và *oa_send_text*.

Lưu ý: địa chỉ `trycloudflare.com` đổi mỗi lần bot khởi động lại → phải xác thực domain và dán webhook lại.
Zalo OA chỉ cho trả lời người đã **quan tâm (follow) OA** và nhắn OA trong **7 ngày** gần nhất.
**OA phải mua gói dịch vụ** (zalo.cloud/oa/pricing) thì Zalo mới cho gửi tin tư vấn qua API — chưa có gói, Zalo trả lỗi `-224`. Khi đó bot ngừng gọi AI cho OA (đỡ tốn token), tin khách vẫn về Hộp thư, bạn trả lời tay ở oa.zalo.me. Mua gói xong, bot tự thử gửi lại sau tối đa 6 giờ (hoặc khởi động lại bot).

### Facebook Fanpage
1. developers.facebook.com → tạo app (loại Business) → thêm sản phẩm **Messenger**.
2. Nối Trang → tạo **Page Access Token**; ghi **Page ID**.
3. Messenger → Webhooks: dán **Callback URL** và **Verify token** từ trang quản trị, đăng ký trường `messages`, `messaging_postbacks`, `message_echoes`, `standby` (thiếu `message_echoes` thì bot không biết nhân viên đã trả lời).
4. Trang quản trị → Fanpage → Thêm Trang → dán Page ID, Token. **Bắt buộc** dán cả **App Secret** để bot kiểm chữ ký; thiếu thì không nhận được tin nào.
   Bấm **Lưu**: bot tự kiểm token đúng Trang chưa và tự đăng ký Trang nhận tin (subscribed_apps). Báo lỗi thì đọc dòng cảnh báo — thường là dán nhầm User token thay vì Page token.
5. Muốn trả lời người ngoài (không phải admin app) thì app phải qua duyệt quyền `pages_messaging` của Meta.
6. Mỗi Trang chỉ nên có một bot trả lời. Đang dùng Botcake, Pancake hay bot khác thì tắt bên đó; nếu không, khách nhận hai câu và ChannelCue tự im 2 giờ mỗi khi bên kia trả lời. Nên tắt cả tin trả lời tự động của Meta để khách chỉ nhận một câu.

### Telegram
Nhắn @BotFather → `/newbot` → dán token. Xong.

### Website (khung chat nổi)
Mục Kết nối → thẻ **Website** → chép dòng `<script src="https://<địa chỉ bot>/web/widget.js" async></script>` dán vào trước `</body>` của website (WordPress: plugin "Insert Headers and Footers" hoặc "WPCode"). Góc phải dưới hiện nút chat; khách nhắn là bot trả lời, tin về Hộp thư với nhãn Website, bạn trả lời tay từ Hộp thư thì khách thấy ngay trên trang.
- Đổi tên khung, màu, câu chào ngay ở thẻ đó rồi Lưu (website cập nhật sau tối đa 5 phút).
- Đường hầm tạm (trycloudflare) đổi địa chỉ mỗi lần bot khởi động lại, phải dán lại mã.
- Mỗi IP nhắn tối đa 15 tin/phút; khách quay lại trang trong 24 giờ vẫn thấy câu trả lời, kể cả khi app vừa mở lại.

## Soạn lịch đăng từ Google Sheet

Vào **Đăng bài → Lịch đăng → Google Sheet**, sao chép mã và làm theo các bước trên màn hình. Cài một lần; nên đặt `BACKEND_URL` để địa chỉ không đổi.

Trên tab `Bài đăng`: điền giờ (`dd/mm/yyyy hh:mm`), nội dung, link Drive (mỗi dòng một link), nơi đăng (chép đúng tên ở tab `Nơi đăng`). Chủ chọn `duyet` để hẹn, `huy` để huỷ. Cột `Kết quả` do app ghi.

- Ảnh PNG, JPG, WEBP; video MP4, MOV; tối đa 1GB. Ảnh HEIC của iPhone cần đổi sang JPG.
- Video lớn mất nhiều phút để lấy về: đo thật khoảng 38MB mỗi phút. Hẹn giờ sớm hơn.
- Google giới hạn thời gian chạy mỗi ngày, ước chừng vài GB video.
- Không chia sẻ dự án script: trong đó có khoá của app.
- Chọn `duyet` rồi mà sửa dòng thì phải duyệt lại. Bản cũ trong app dừng ngay.
- Xoá một dòng đã hẹn là huỷ bài đó.
- Dán link Drive dạng chữ. Đừng chèn ảnh thẳng vào ô, đừng đổi link thành thẻ.
- Sheet bị khoá, người soạn chỉ sửa được cột B đến E của các dòng có sẵn. Hết dòng thì thêm dòng ở cuối rồi chạy lại `install`.

## 4. Chi phí

Mỗi tin bot trả lời trừ credit theo model đã chọn (mặc định `deepseek-v4-flash`, rẻ nhất).
Mỗi lượt chỉ gửi: vai trò ngắn + 6 tin gần nhất (mỗi tin ≤ 500 ký tự) + tối đa 3 đoạn tài liệu.
Đặt trần chi tiêu theo ngày cho API key ở revidapi.com/dashboard → API key, để bot không bao giờ tiêu quá số bạn muốn.

## 5. Khi bot không trả lời

| Thấy gì | Làm gì |
|---|---|
| Zalo: *mất kết nối* | Có ai mở Zalo Web bằng số đó? Đóng lại; bot tự nối lại sau 30 giây. Vẫn không được → quét QR lại |
| Nhật ký báo hết credit | Nạp thêm, hoặc nâng trần chi tiêu ngày |
| Fanpage im lặng sau khi khởi động lại | Địa chỉ HTTPS miễn phí đã đổi → copy Callback URL mới vào Facebook. Dùng tên miền cố định thì app tự đăng ký lại Trang khi mở và mỗi giờ; xem lỗi trong nhật ký |
| Hộp thư có ô đỏ **⚠ Chưa gửi tới khách** | Bot đã soạn câu trả lời nhưng kênh từ chối gửi — ô đỏ ghi rõ lý do. Hay gặp nhất: Zalo OA *lỗi token* |
| Zalo OA: **Zalo chặn gửi** (lỗi -224) | OA chưa mua gói dịch vụ — mua ở zalo.cloud/oa/pricing; trong lúc chờ trả lời tay ở oa.zalo.me |
| Zalo OA: **lỗi token** | Tạo Refresh token mới (API Explorer → đúng ứng dụng → OA Access Token), kiểm Secret key là *Khóa bí mật của ứng dụng* → dán → Lưu → nhắn thử |
| Bot trả lời sai giá | Bổ sung tài liệu, hoặc thêm vào Hỏi nhanh |

Muốn một khách cụ thể không bị bot trả lời (người quen, đang có nhân viên chat tay): copy mã cuộc trong
**Nhật ký** (vd `zalo:123456`) vào ô *Không trả lời các cuộc*.

## 6. Bảo mật

- Token Zalo/Facebook/Telegram và API key chỉ nằm trên máy bạn (thư mục `data` của chat-hub),
  không gửi cho AI và không gửi về RevidAPI.
- Token và API key được mã hoá trong `cau-hinh.json`. Chép dữ liệu sang máy hay tài khoản Windows khác thì phải nhập lại
  (trừ khi đặt `CHANNELCUE_SECRET_KEY`); bản gốc được giữ ở `cau-hinh.json.khong-giai-duoc`.
- App không có mật khẩu đăng nhập và chỉ nghe `127.0.0.1`: ai dùng được máy này là dùng được app.

## Tắt máy, mở lại có phải làm gì không?

Không. Chạy lại `npm start`, bot tự mở lại phiên Zalo cá nhân đã quét và token OA/Fanpage/Telegram đã lưu. Lịch sử chat và tài liệu nằm trong SQLite.
Hai trường hợp cần làm lại: (1) đang dùng đường hầm `trycloudflare.com` — địa chỉ đổi, phải dán webhook Zalo OA/Fanpage lại; (2) Zalo cá nhân bị đăng xuất (mở Zalo Web bằng số đó, hoặc Zalo tự đăng xuất) — quét QR lại.

## Chấm điểm bot tìm tài liệu (miễn phí)

```bash
npm run build && node dist/backend/modules/chat-hub/score-search.mjs
```

Lần đầu tự tạo `data/cau-mau.txt` từ các câu nhân viên đã trả lời. Mỗi dòng: `câu khách hỏi | chữ phải có`.
Câu ✗ nghĩa là tài liệu thiếu hoặc gọi tên khác cách khách gọi — sửa tài liệu rồi chạy lại.

## Giao việc qua chat

Chủ (kênh đã nối bằng mã chủ):
- `#viec Tên việc @tên người 30/10` — tạo việc; người và hạn có thể bỏ. Người nhận đã nối chat sẽ được báo ngay.
- `#ds` — việc đang mở, kèm mã 4 ký tự. `#xong <mã>` — đánh dấu xong.

Nhân viên nối một lần: chủ nhắn bot `#ma <mã nhân viên>` để lấy mã nối, nhân viên nhắn `#toi <mã nhân viên> <mã nối>` (không nối được từ khung chat web). Sau đó `#ds` chỉ thấy việc của mình, `#xong <mã>` thì chủ được báo.

Nhắc hạn: từ 09:00 mỗi ngày, việc hạn ngày mai được nhắc một lần cho chủ và cho người được giao. Đổi giờ bằng `NHAC_HAN=08:00`, tắt bằng `NHAC_HAN=tat`. Báo cáo sáng/tối: `BAO_SANG` (07:30), `BAO_TOI` (21:00).
