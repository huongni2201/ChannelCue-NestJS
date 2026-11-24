# Thiết kế: tái cấu trúc `apps/kenh-chat` (tên tiếng Anh, tách module, pattern)

Ngày: 2026-11-24 · Trạng thái: chờ duyệt

## Mục đích

`apps/kenh-chat` (~4,9k dòng) khó đọc và khó mở rộng: tên file, hàm, biến tiếng Việt không dấu; `server.mts` 1118 dòng gộp khởi tạo, cấu hình, hơn 50 route trong một hàm, và code tên miền/tunnel; thêm một kênh chat mới phải sửa nhiều chỗ. Mục tiêu: đọc được bởi người không rành tiếng Việt, thêm kênh/route mới bằng một file, sửa một miền không đụng miền khác. **Hành vi không đổi.**

## Mục tiêu / Không phải mục tiêu / Điều phải tránh

Mục tiêu:
- Đổi tên file, class, hàm, biến cục bộ, tham số nội bộ sang tiếng Anh.
- Tách `server.mts` thành router + module route theo miền; vào `server.mts` chỉ còn khởi tạo và `listen`.
- Một interface `Channel` + registry cho 5 kênh (Zalo cá nhân, Zalo OA, Fanpage, Telegram, Web), mỗi kênh một file.
- Gom hàm dùng chung vào `lib/`.

Không phải mục tiêu (làm đợt sau, có migration riêng nếu cần):
- Đổi tên bảng/cột DB, URL API, khóa JSON trong `cau-hinh.json`, khóa JSON trả về cho giao diện, chữ hiển thị cho người dùng, khóa dữ liệu `revidapi-*`.
- Bật type-check chặt cho cả app (`tsconfig.server.json` đang `noCheck`), dựng DI container, đổi database.
- `apps/dung-video`, `src/`, `public/` (làm sau).

Điều phải tránh (thất bại dù test xanh): làm hỏng dữ liệu hoặc cấu hình khách đang chạy; đổi URL webhook đã dán vào Zalo/Facebook; bỏ bước kiểm tra bảo mật khi di chuyển code (chống SSRF `ipNoiBo`/`anToan`, kiểm mật khẩu, kiểm phiên, kiểm chữ ký webhook, che bí mật).

## Ràng buộc đã thấy trong repo

- Tên khóa trong `cau-hinh.json` (`matKhau`, `tenMien`, `hoiNhanh`…), cột DB (`tai_lieu`, `cuoc`, `tin`…) và JSON API được `quan-tri.ts`/`web-widget.ts` và dữ liệu đã lưu dùng ⇒ **giữ nguyên**. Code mới truy cập chúng qua tên tiếng Anh ở lớp trung gian chỉ khi rẻ; còn lại ghi vào bảng đối chiếu (mục Bảng đối chiếu) để người đọc không lạc.
- Build: `tsconfig.server.json` chỉ `include: ["*.mts"]`, `rootDir: "."` ⇒ thư mục con phải thêm vào `include`.
- Điểm vào giữ nguyên: `dist/server.mjs` (do `src/gop.ts` nạp), `quan-tri.html`, `dist/client/quan-tri.js`, `dist/client/web-widget.js`, URL `/kenh-chat/...`, `/webhook/...`, `/web/...`, `/bang/...`.
- Test đang import `apps/kenh-chat/dist/{postgres,nhat-ky,ve,da-nhac}.mjs` ⇒ sửa đường dẫn import khi đổi tên.
- `server.mts` có tác dụng phụ khi nạp (đọc cấu hình, mở DB, `setInterval`, chạy tunnel); `REVID_GOP=1` tắt `listen`.
- Code đang `noCheck` ⇒ lỗi sai tên khi đổi tên không bị trình biên dịch bắt; test và smoke test là lưới an toàn chính.

## Các cách đã cân nhắc

- A. Tách theo miền (đã chọn): router + module route, `Channel` + registry, `lib/`, đổi tên. Đổi lại: diff lớn nên làm theo bước nhỏ.
- B. Chỉ đổi tên + gom hàm: ít rủi ro nhưng `server.mts` vẫn là một khối, thêm kênh vẫn sửa nhiều chỗ.
- C. Tầng domain/application/infrastructure + DI: quá nặng cho 4,9k dòng, nhiều nghi thức, ít lợi ích.

## Thiết kế (cách A)

### Bố cục thư mục

```
apps/kenh-chat/
  server.mts            entry: nạp cấu hình, tạo app, listen (giữ tên)
  bootstrap.mts         composition root: dựng service, đăng ký kênh, hẹn giờ
  config.mts            ConfigStore: load/save cau-hinh.json (ghi atomic, chmod 0600), mặc định, mật khẩu/bí mật sinh tự động
  http/
    router.mts          Router: route(method, path, handler, {auth}); khớp chính xác hoặc tiền tố
    context.mts         RequestContext (req, res, url, session, role, json(), readBody())
    auth.mts            phiên đăng nhập, vai trò chủ/nhân viên, kiểm nguồn gốc (CORS/NGUON_BANG), IP thật
    routes/
      auth.mts          đăng nhập/đăng xuất
      status.mts        trạng thái, kênh đang chạy, nhật ký
      settings.mts      cấu hình, thẻ/mẫu
      documents.mts     tài liệu (pdf/office/text), thử bot
      inbox.mts         hộp thư, gửi, ghi nhớ, tiếp quản, thẻ, giao việc
      staff.mts         nhân viên, khách hàng, thống kê
      erp.mts           /api/erp/*
      channels.mts      zalo QR/ngắt, kênh đang bật
      webhooks.mts      facebook, zalo-oa, woocommerce, google-sheet
      web-widget.mts    /web/widget.js, /web/tin
      static.mts        giao diện quản trị, /bang/*
      domain.mts        tên miền, tunnel (gọi tunnel/)
  channels/
    channel.mts         interface Channel + kiểu tin
    registry.mts        ChannelRegistry: đăng ký, tra theo id, chạy/dừng cả nhóm
    sent-tracker.mts    SentTracker (bản DaGui hiện tại)
    zalo-personal.mts, zalo-oa.mts, facebook-page.mts, telegram.mts, web-chat.mts
  domain/
    inbox.mts           (hop-thu)          knowledge-base.mts (kho-tai-lieu)
    reply-engine.mts    (tra-loi, BoNao→ReplyEngine)
    permissions.mts     (quyen)            owner-report.mts (bao-cao-chu)
    ai-staff.mts        (nhan-vien-ai)     ops-advisor.mts (tu-van-hanh)
    post-scheduler.mts  (dang-bai)         scoring.mts (cham-diem)
    stats.mts           (so-lieu)          market.mts (thi-truong)
    erp.mts             (erp)              journal.mts (nhat-ky)
    tickets.mts         (ve)               reminded.mts (da-nhac)
  lib/
    text.mts            bỏ dấu, giải mã thực thể, chuẩn hóa
    documents.mts       đọc chữ từ pdf/docx/xlsx/zip
    password.mts        băm/kiểm mật khẩu (scrypt)
    safe-fetch.mts      tải URL có chặn IP nội bộ, theo chuyển hướng từng chặng (từ noi-dung)
    browser.mts         (trinh-duyet)
  tunnel/               tên miền + cloudflared (từ moDuongHam/datTenMien/…)
  postgres.mts          giữ nguyên
  quan-tri.html, quan-tri.ts, web-widget.ts   giữ tên (URL đã phát hành), đổi tên biến cục bộ
```

(Danh sách file thật chốt khi dựng; tên trong ngoặc là file cũ. File ≤ ~300 dòng là đích, không phải luật.)

### Pattern và lý do

- **Strategy + Registry cho kênh.** Interface tối thiểu: `id`, `status`, `send(threadId, text, kind)`; tùy chọn: `start()`/`stop()` (Zalo, Telegram), `handleWebhook(body, headers)` (OA, Fanpage), `pollOrConnect…`. Hôm nay `server.mts` gọi trực tiếp từng lớp và tự giữ `ZALO` map; sau đó chỉ tra registry, route webhook tìm kênh theo id. Thêm kênh = thêm file + một dòng đăng ký.
- **Router + Command-style handler.** Mỗi route là hàm `(ctx) => result` đăng ký vào bảng; kiểm quyền (chủ / nhân viên chỉ được Hộp thư) làm một lần ở router thay vì chuỗi `if` dài. Danh sách route lấy y nguyên từ `server.mts` hiện tại, không thêm bớt.
- **Composition root (`bootstrap.mts`).** Nơi duy nhất `new` các service và nối chúng (hiện nằm rải ở đầu `server.mts`, gồm vài chỗ gán sau như `boNao.erp = erp`, `hopThu.sauGhi = …`). Các route nhận service qua tham số, không import trạng thái toàn cục. Không dùng thư viện DI.
- **Config store.** Gói biến toàn cục `CH`/`ghiCauHinh`/`layCauHinh` thành một đối tượng có `get()`/`patch()`; hành vi ghi atomic + chmod 0600 giữ nguyên.
- Không thêm pattern nào khác (không Factory/Observer/Repository mới) nếu không có hai nơi dùng thật.

### Quy ước đặt tên (do tôi chọn, theo tiền lệ `openDatabase`/`insertChunks` đã có)

- File `kebab-case.mts`; class `PascalCase`; hàm/biến `camelCase`; hằng `UPPER_SNAKE`.
- Dịch theo nghĩa, không dịch từng chữ: `hopThu`→`inbox`, `boNao`→`replyEngine`, `khoTaiLieu`→`knowledgeBase`, `nhanVienAi`→`aiStaff`, `ghiNhatKy`→`writeJournal`, `bao`(báo lỗi)→`reportError`, `tiepQuan`→`takeOver`, `quetQR`→`scanQr`, `trangThai`→`status`.
- Chuỗi hiển thị cho người dùng, khóa dữ liệu, tên bảng/cột: không đổi.

### Bảng đối chiếu khóa dữ liệu (giữ nguyên)

Tạo `apps/kenh-chat/GLOSSARY.md`: khóa cấu hình, cột DB, field JSON API ↔ nghĩa tiếng Anh (ví dụ `matKhau` = admin password, `tenMien` = custom domain, `cuoc` = conversation, `tin` = message, `the` = tag). Để người đọc biết `row.cuoc` là gì dù tên chưa đổi.

## Thứ tự làm (mỗi bước build + test xanh, commit riêng)

0. **Lưới an toàn.** Test đặc trưng: nạp `dist/server.mjs` với `REVID_GOP=1`, `KENH_DATA` tạm, DB test; `listen(0)`; khẳng định (a) danh sách route + mã trả về cho từng route khi chưa đăng nhập (401/403/404), (b) đăng nhập đúng/sai, (c) nhân viên chỉ vào được Hộp thư, (d) webhook sai chữ ký bị từ chối, (e) `/web/widget.js` và trang quản trị trả 200. Chạy trên code hiện tại, phải xanh trước khi đụng gì.
1. `lib/` + đổi tên hàm dùng chung (không đổi logic).
2. `channels/`: interface, registry, tách `kenh.mts` thành 5 file + `SentTracker`.
3. `http/`: router, auth, tách route; `server.mts` còn bootstrap; `config.mts`; `tunnel/`.
4. Đổi tên và di chuyển file domain còn lại; cập nhật `tsconfig.server.json include`, import trong test, `src/gop.ts` nếu cần, kịch bản `cai-dat*.sh/.ps1` nếu có tham chiếu tên file.
5. `GLOSSARY.md`, cập nhật `HUONG-DAN.md`/README nếu nhắc tên file.

## Rủi ro đã biết

- `noCheck` + đổi tên hàng loạt: sai tên chỉ lộ lúc chạy. Giảm bằng bước 0, bằng việc dùng công cụ đổi tên có kiểm (grep mọi tham chiếu trước khi đổi), và chạy `tsc` với `noCheck:false` thử một lần để lấy danh sách lỗi "không tìm thấy tên" (chỉ để soi, không bắt buộc sạch).
- Thứ tự khởi tạo trong `server.mts` có chỗ gán muộn và monkey-patch `erp.ghiNhieu`; chuyển vào `bootstrap.mts` phải giữ nguyên thứ tự và hành vi.
- Cổng `kiemBanQuyen` (bản quyền) và code tên miền/tunnel gọi lệnh hệ thống (`cloudflared`, `bash dat-ten-mien.sh`) khó test tự động: chỉ di chuyển, không sửa; kiểm tay trên máy có tunnel nếu muốn chắc.
- Kịch bản cài đặt chưa đọc; chưa biết có chỗ nào gõ cứng tên file `.mjs`. Grep ở bước 4.

## Để người dựng quyết

Chia nhỏ file thế nào cho đẹp, tên chính xác từng hàm, có cần `Channel.handleWebhook` hay giữ `nhan(body)` riêng cho từng kênh, ranh giới `lib/` và `domain/`.
