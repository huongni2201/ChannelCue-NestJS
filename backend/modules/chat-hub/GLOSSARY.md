# Bảng đối chiếu tên dữ liệu (Kênh Chat)

Tên trong mã, JSON nội bộ và SQLite dùng tiếng Anh. Giao diện, câu lệnh chat của người dùng, nhãn Sheet và tiêu đề CSV vẫn dùng tiếng Việt. Các khóa trong yêu cầu gửi RevidAPI theo hợp đồng của nhà cung cấp.

Dùng cơ sở dữ liệu mới, cấu hình trong `config.json` và các biến môi trường trong [mẫu cấu hình](../../../.env.example). Không có bước chuyển đổi từ phiên bản cũ.

## Bảng SQLite

Xem [lược đồ ban đầu](../../migrations/001-init.sql). Bảng `erp` chứa các bản ghi theo `db`, `store` và `id`. Bảng `erp_counters` giữ số thứ tự.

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

Tin nhắn có `role` thuộc `customer`, `bot`, `staff`, `error` hoặc `note`. Hàng đợi học dùng `pending`, `approved`, `missing`. Kênh thử là `sandbox`, nhóm là `group`.

## API hiện tại

Đường dẫn dưới đây tính từ `/chat-hub`. Lỗi HTTP trả trường `error`.

| Đường dẫn | Dữ liệu |
| --- | --- |
| `/web/messages` | Gửi `code`, `text`, `id`. Đọc bằng `code` và `after` |
| `/api/erp/me` | `role`, `name`, `department`, `departmentName` |
| `/api/erp/write` | `machineId` và `changes` gồm các phần tử có `db`, `store`, `id`, `v` |
| `/api/erp/changes` | Tham số `from`. Kết quả có `seq`, `complete` và `changes` |
| `/api/erp/count` | Số bản ghi, thông tin Drive và trạng thái đồng bộ Sheet |
| `/api/erp/import-csv` | `csv` và `kind` |

## Khóa cấu hình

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
| `web` | `name`, `color`, `greeting` |
| `dangBai` → `publishing` | Cấu hình lịch đăng |
| `sheets` | Mỗi phần tử có `link` và `kind` |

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

## Sheet đăng bài

`postSheetSecret` (config.json) là khoá của cửa nhận Sheet đăng bài. `db.postSheet` nối ID dòng → `{postId, applied}`. Sheet hiển thị `nhap`, `duyet`, `huy`. Script gửi `draft`, `approved`, `cancelled` tương ứng. Tạo lại script sau khi đổi phiên bản.
