# Bảng đối chiếu tên dữ liệu (Kênh Chat)

Mã nguồn đã dùng tên tiếng Anh cho file, class, hàm. **Tên dữ liệu vẫn là tiếng Việt** vì chúng nằm trong
database, file `cau-hinh.json`, JSON mà giao diện đọc, và dữ liệu khách đã lưu. Đổi chúng cần migration
và sửa giao diện cùng lúc, nên chưa làm. Bảng này giúp đọc code mà không lạc.

## Bảng PostgreSQL (`migrations/001`, `002`)

| Bảng | Nghĩa | Cột chính |
|---|---|---|
| `tai_lieu` | tài liệu của cửa hàng (knowledge base) | `ten` tên tệp, `chu` nội dung, `luc` thời điểm lưu (ms) |
| `doan` | đoạn đã cắt từ tài liệu để tìm | `ten` tên tài liệu, `chu` nội dung đoạn, `chi_muc` chỉ mục tìm kiếm |
| `cuoc` | cuộc chat (conversation) | `khoa` = `kenh:ma`, `kenh` kênh, `ma` mã khách, `ten` tên, `loai` riêng/nhóm, `tiep_quan_den` bot im đến lúc (ms), `chua_doc` số tin chưa đọc, `tin_cuoi` tin cuối, `giao` nhân viên được giao, `the` thẻ (JSON), `xong` đã xử lý, `ghi_nho` trí nhớ về khách |
| `tin` | tin nhắn (message) | `khoa` cuộc, `vai` khach / bot / nhan_vien / loi, `chu` nội dung, `luc` thời điểm, `token` token AI tốn, `nguon` nguồn |
| `nho_khach` | trí nhớ dài hạn theo người | `nguoi`, `ghi_nho`, `luc` |
| `hoc` | câu bot học từ nhân viên | `hoi` câu hỏi, `tra` câu trả lời, `trang` trạng thái duyệt, `khoa` cuộc nguồn |
| `erp`, `erp_dem` | bảng dữ liệu công ty dạng khóa-giá trị | `db`/`kho`/`id` khóa, `v` giá trị (JSON), `seq` số thứ tự thay đổi |
| `nhat_ky` | nhật ký lỗi và sự kiện | `luc`, `du_lieu` |
| `ve` | vé câu bot không trả lời được, hỏi chủ | `so` số vé, `khoa` cuộc, `hoi` câu hỏi, `xong` đã trả lời |
| `da_nhac` | đã nhắc rồi (chống nhắc lặp) | `loai`, `khoa` |

## Khóa trong `cau-hinh.json` và JSON API

| Khóa | Nghĩa |
|---|---|
| `bat` | bot đang bật |
| `khoa` | API key RevidAPI |
| `matKhau` | mật khẩu trang quản trị của chủ |
| `nhanVien` | danh sách nhân viên `{id, ten, boPhan, mk}`; `mk` là mật khẩu đã băm |
| `boPhan` | bộ phận của nhân viên (xem `DEPARTMENTS` trong `domain/permissions.mts`) |
| `tenMien` | tên miền riêng |
| `vaiTro`, `gio`, `ngoaiGio`, `khiLoi` | lời nhắc hệ thống, giờ làm việc, câu trả lời ngoài giờ / khi lỗi |
| `hoiNhanh` | câu hỏi nhanh `{khi, tra}` |
| `the`, `mau` | thẻ khách `{id, ten, mau, tu}` và câu trả lời mẫu `{tat, chu}` |
| `chuyenChu`, `cauCho`, `baoChu` | hỏi chủ khi bot không biết |
| `zalo`, `zaloOA`, `facebook`, `telegram`, `web` | cấu hình từng kênh |
| `dangBai` | kênh đăng bài (token đi qua `/api/kenh-dang`, không trả ra giao diện) |
| `sheets`, `driveThuMuc` | nguồn dữ liệu Google Sheet / thư mục Drive |
| `woocommerce.biMat`, `sheetBiMat` | bí mật ký webhook |

## URL API (giữ nguyên)

`/api/dang-nhap` đăng nhập · `/api/dang-xuat` đăng xuất · `/api/trang-thai` trạng thái ·
`/api/cau-hinh` cấu hình · `/api/hop-thu*` hộp thư (inbox) · `/api/tai-lieu*` tài liệu ·
`/api/nhan-vien` nhân viên · `/api/khach-hang` khách hàng · `/api/thong-ke` thống kê ·
`/api/nhat-ky` nhật ký · `/api/ten-mien` tên miền · `/api/the-mau` thẻ và mẫu · `/api/hoc*` bot học ·
`/api/kenh-dang` kênh đăng bài · `/api/erp/*` dữ liệu công ty.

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
