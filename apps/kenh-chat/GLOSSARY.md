# Bảng đối chiếu tên dữ liệu (Kênh Chat)

Mã nguồn đã dùng tên tiếng Anh cho file, class, hàm; bảng và cột DB đã đổi (mục dưới). **Còn tiếng Việt:** giá trị lưu trong cột,
dữ liệu ERP, `dangBai`/`sheets`, khóa `{loi: ...}` trong phản hồi lỗi, và gói tin gửi RevidAPI. Bảng này giúp đọc code mà không lạc.

## Bảng PostgreSQL (migration `003-english-names.sql`)

Đã đổi sang tiếng Anh. Hoàn tác: `migrations/down/003-english-names.down.sql`. Bảng `erp`, `erp_dem` giữ nguyên.
JSON mà API trả về dùng đúng tên cột (snake_case) cho dữ liệu đọc thẳng từ DB.

| Bảng mới (cũ) | Nghĩa | Cột (cũ → mới) |
|---|---|---|
| `documents` (`tai_lieu`) | tài liệu của cửa hàng | `ten`→`name`, `chu`→`content`, `luc`→`saved_at` |
| `document_chunks` (`doan`) | đoạn cắt để tìm kiếm | `ten`→`document_name`, `chu`→`content`, `chi_muc`→`search_vector` |
| `conversations` (`cuoc`) | cuộc chat | `khoa`→`key` (`kênh:mã`), `kenh`→`channel`, `ma`→`contact_id`, `ten`→`name`, `loai`→`kind`, `tiep_quan_den`→`human_takeover_until`, `chua_doc`→`unread_count`, `tin_cuoi`→`last_message`, `luc`→`updated_at`, `ghi_nho`→`memory`, `giao`→`assignee`, `the`→`tags` (JSON), `xong`→`resolved` |
| `messages` (`tin`) | tin nhắn | `khoa`→`conversation_key`, `vai`→`role`, `chu`→`text`, `luc`→`sent_at`, `token`→`tokens`, `nguon`→`source` |
| `customer_memory` (`nho_khach`) | trí nhớ dài hạn theo người | `nguoi`→`person`, `ghi_nho`→`memory`, `luc`→`updated_at` |
| `learned_answers` (`hoc`) | câu bot học từ nhân viên | `hoi`→`question`, `tra`→`answer`, `trang`→`status`, `khoa`→`conversation_key`, `luc`→`created_at` |
| `tickets` (`ve`) | vé hỏi chủ; chuỗi `ticket_no_seq` | `so`→`ticket_no`, `khoa`→`conversation_key`, `hoi`→`question`, `ten`→`customer_name`, `luc`→`created_at`, `xong`→`resolved` |
| `journal` (`nhat_ky`) | nhật ký lỗi và sự kiện | `luc`→`logged_at`, `du_lieu`→`data` |
| `reminded` (`da_nhac`) | đã nhắc rồi | `loai`→`kind`, `khoa`→`item_key`, `luc`→`reminded_at` |

Giá trị lưu trong cột vẫn tiếng Việt: `role` = `khach`/`bot`/`nhan_vien`/`loi`/`ghi_chu`, `status` = `cho`/`duyet`/`thieu`,
kênh thử `thu`, `kind` = `nhom`, khóa ghi nhớ khách (`Tên`, `SĐT`…).

## JSON của API (đã đổi)

`/api/hop-thu*`, `/api/hoc*`, `/api/tai-lieu*`, `/api/thu`, `/api/thong-ke`, `/api/khach-hang` dùng tên tiếng Anh cho cả
thân yêu cầu lẫn phản hồi (`key`, `text`, `memory`, `staffId`, `tags`, `resolved`, `enabled`, `question`, `answer`, `status`, `name`…).
`/api/trang-thai`: `unreadTotal` (cũ `chuaDoc`), `documents` (cũ `taiLieu`). 

## Khóa trong `cau-hinh.json` (đã đổi sang tiếng Anh)

Tên tệp giữ `cau-hinh.json`. Khi nạp, `migrateLegacyConfig` (`config.mts`) tự đổi khóa cũ sang mới, ghi lại tệp và để một bản gốc
`cau-hinh.json.bak-vi` (chỉ tạo một lần). Các khóa này cũng là hình dạng JSON của `/api/config` và `config` trong `/api/status`.

| Cũ → mới | Nghĩa |
|---|---|
| `bat`→`enabled`, `khoa`→`apiKey`, `coSo`→`apiBaseUrl` | bot đang bật, API key RevidAPI, địa chỉ API |
| `modelDuPhong`→`fallbackModel`, `hanGiay`→`timeoutSeconds`, `toiDaRa`→`maxOutputTokens` | model dự phòng, hạn chờ model chính, độ dài trả lời |
| `vaiTro`→`persona`, `gio`→`activeHours`, `ngoaiGio`→`afterHoursReply`, `khiLoi`→`onErrorReply` | lời nhắc hệ thống, giờ làm việc, câu ngoài giờ / khi lỗi |
| `hoiNhanh`→`quickReplies` `{khi→when, tra→reply}` | câu hỏi nhanh |
| `the`→`tags` `{ten→name, mau→color, tu→keywords}`, `mau`→`templates` `{tat→shortcut, chu→text}` | thẻ khách, câu trả lời mẫu |
| `chuyenChu`→`askOwnerWhenUnsure`, `cauCho`→`waitingReply`, `maChu`→`ownerCode` | hỏi chủ khi bot không biết |
| `baoChu`→`ownerChannel` `{kenh→channel, ma→contactId, ten→name, luc→linkedAt}`, `nvKenh`→`staffChannels` | nơi báo chủ / nhân viên |
| `botImKhiGiao`→`botSilentWhenAssigned`, `chiaTuDong`→`autoAssign`, `boQua`→`ignoreList` | quy tắc giao việc, cuộc bot bỏ qua |
| `matKhau`→`password`, `nhanVien`→`staff` `{ten→name, boPhan→department, mk→passwordHash}` | mật khẩu chủ, danh sách nhân viên |
| `zalo`, `telegram`: `traLoiNhom`→`replyInGroups`, `tenGoi`→`mentionName` | trả lời trong nhóm |
| `zaloOA`: `xacThucNoiDung`→`verifyContent`, `xacThucTen`→`verifyFileName`, `lamMoiLuc`→`refreshedAt` | xác thực domain Zalo OA |
| `facebook`: `maXacMinh`→`verifyToken`, `trang`→`pages` `{ten→name}` | Fanpage |
| `web`: `ten`→`name`, `mau`→`color`, `chao`→`greeting` | khung chat web (widget vẫn nhận `ten/mau/chao` qua `window.__KC`) |
| `woocommerce.biMat`→`secret`, `sheetBiMat`→`sheetSecret` | bí mật ký webhook |
| `tenMien`→`customDomain`, `driveThuMuc`→`driveFolder` | tên miền riêng, thư mục Drive |
| `dangBai`, `sheets` | **giữ nguyên** (Lịch đăng bài và nhập Google Sheet) |

`/api/status`: `cauHinh`→`config`, `kenh`→`channels`, `toi`→`viewer`, `nhanVien`→`staff`, `the`→`tags`, `mau`→`templates`, `loiOA`→`oaError`, `loiGoi`→`apiError`,
`qrTk`→`qrByAccount`, `tenMien`→`customDomain {running, name, canAutoInstall, port}`, `webhook.goc/loi`→`origin/error`, `diaChiNhanVien`→`staffUrls`. `kenhDang` giữ nguyên.

## URL API

URL mới (query: `key`, `search`, `days`, `tag`, `withPhone`, `account`, `name`). Tên cũ vẫn chạy: `http/legacy-paths.mts` đổi URL và tham số query cũ
sang mới trước khi vào route (không đổi thân yêu cầu cũ).

`/api/login` (cũ `dang-nhap`, thân nhận `password` hoặc `matKhau`) · `/api/logout` · `/api/auto-login` (`tu-noi`) · `/api/status` (`trang-thai`) ·
`/api/config` (`cau-hinh`) · `/api/inbox` + `/messages /send /note /memory /takeover /tags /resolved /assign` (`hop-thu*`) · `/api/learning` + `/review` (`hoc*`) ·
`/api/documents` + `/pdf /office /delete` (`tai-lieu*`) · `/api/bot-test` (`thu`) · `/api/staff` (`nhan-vien`, thân `{action: add|remove|reset-password|auto-assign|bot-silent|department}`) ·
`/api/customers` (`khach-hang`) · `/api/stats` (`thong-ke`) · `/api/journal` (`nhat-ky`) · `/api/custom-domain` (`ten-mien`) · `/api/tags-templates` (`the-mau`) ·
`/api/zalo/disconnect` (`zalo/ngat`).
**Giữ nguyên** vì bảng quản lý ngoài repo dùng: `/api/erp/*`, `/api/kenh-dang`, cookie `phien`, header `X-Phien`, và phản hồi đăng nhập `{phien, vai, ten, boPhan}`.

## Tên mã nguồn cũ → mới

| Cũ | Mới |
|---|---|
| `hop-thu.mts` `HopThu` | `domain/inbox.mts` `Inbox` |
| `kho-tai-lieu.mts` `KhoTaiLieu` | `domain/knowledge-base.mts` `KnowledgeBase` |
| `tra-loi.mts` `BoNao` | `domain/reply-engine.mts` `ReplyEngine` |
| `quyen.mts` | `domain/permissions.mts` |
| `nhan-vien-ai.mts` `NhanVienAi` | `domain/ai-staff.mts` `AiStaff` |
| `bao-cao-chu.mts` | `domain/owner-report.mts` |
| `kenh.mts` | `channels/*.mts` (`Channel`, `ChannelRegistry`) |
| `noi-dung.mts` | `lib/web-content.mts` |
| `cham-diem.mts` | `score-search.mts` (lệnh: `node dist/score-search.mjs`) |

## Method và khóa dịch vụ đã đổi tên (lượt 2)

| Cũ | Mới |
|---|---|
| `hopThu.ghi/ganNhat/cuoc/tin/giao/thongKe/danhSach/don` | `inbox.recordMessage/recentMessages/getConversation/listMessages/assign/getStats/listConversations/pruneOld` |
| hook `sauGhi`, `theTuDong`, `chonNguoi` của Inbox | `afterRecord`, `autoTags`, `pickAssignee` |
| `erp.docHet/doc/ghiNhieu/doiTu/dem/hang/timHang/ghiTin/batChot/nhapSheet/nhapCsv/xuatCsv/quetThuMuc` | `readAll/readOne/writeMany/changesSince/countRecords/listProducts/findProducts/recordChatMessage/createPendingOrder/importSheet/importCsv/exportCsv/scanFolder` |
| `boNao.traLoi/hoiChu/tinCuaChu/baoViec/ghiBot/guiQua` | `replyEngine.reply/askOwner/handleOwnerMessage/notifyTask/recordBotMessage/sendVia` |
| `kho.danhSach/luu/tim/xoa` | `knowledgeBase.list/save/search/remove` |
| `ve.moi/lay/dong` | `tickets.create/get/close` |
| `nvAi.damBao/vong` | `aiStaff.ensureStaffRecords/runRound` |
| bag `layCauHinh/ghiCauHinh/ghiNhatKy/bao` | `getConfig/patchConfig/logEvent/reportError` |
| bag `hopThu/boNao/kho/nvAi/nhatKy/CONG/GOC` | `inbox/replyEngine/knowledgeBase/aiStaff/journal/PORT/APP_DIR` |

## Quy ước còn lại

- Tên biến cục bộ trong thân hàm đã dịch theo nghĩa; ba loại giữ nguyên: khóa dữ liệu (xem các bảng trên),
  chuỗi hiển thị, và tên 1–2 chữ cái (`d`, `k`, `x`, `ds2`…).
- Vài tên chuyên ngành trong `domain/stats.mts` (dữ liệu mẫu), `domain/market.mts` (nghiên cứu thị trường) và
  `domain/erp.mts` (cột CSV) chưa dịch vì mỗi tên gắn với một cột/khóa dữ liệu tiếng Việt cụ thể.
- Cấu trúc `{ khoaDuLieu: tenBienMoi }` trong tham số destructure là cố ý: giữ khóa JSON, đổi tên biến.
