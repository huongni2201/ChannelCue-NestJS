# 06. Biến trong prompt

| Variable | Nguồn dữ liệu | Kiểu dữ liệu | Default | Nơi sử dụng | Trạng thái | Rủi ro |
|---|---|---|---|---|---|---|
| `cau` | Tin khách + link | string | – | [reply-model.mts:42](../../../backend/modules/chat-hub/domain/reply-model.mts#L42) | Đúng | Rỗng khi chỉ có ảnh; cắt 3.800 ký tự làm mất phần link trước |
| `anh` | Ảnh khách | string[] | bỏ khoá | [reply-model.mts:42](../../../backend/modules/chat-hub/domain/reply-model.mts#L42) | Đúng | Ảnh lớn có thể là link CDN thay vì dữ liệu |
| `doan` | KB + Kho | string[] | `[]` | [reply-model.mts:42](../../../backend/modules/chat-hub/domain/reply-model.mts#L42) | Mất dữ liệu | Tên nguồn bị bỏ |
| `co_tai_lieu` | Có tài liệu hoặc sản phẩm | boolean | `false` | [reply-engine.mts:149](../../../backend/modules/chat-hub/domain/reply-engine.mts#L149) | Dễ hiểu sai | `true` cả khi không tìm thấy gì |
| `vai_tro` | persona + hồ sơ | string | persona mặc định | [reply-model.mts:40](../../../backend/modules/chat-hub/domain/reply-model.mts#L40) | Lỗi | Mất nhãn, cắt đuôi, chuỗi rỗng |
| `lich_su` | 6 tin | `{role, content}[]` | `[]` | [reply-engine.mts:235](../../../backend/modules/chat-hub/domain/reply-engine.mts#L235) | Lỗi khi dồn tin | Lặp câu hiện tại |
| `ten_nguoi` | `senderName` | string | bỏ khoá | [reply-model.mts:43](../../../backend/modules/chat-hub/domain/reply-model.mts#L43) | Đúng | Chỉ có ở nhóm |
| `ghi_nho` | `customer_memory` | object | `{}` | [reply-model.mts:43](../../../backend/modules/chat-hub/domain/reply-model.mts#L43) | Lỗi | Địa chỉ sai |
| `kenh` | Mã kênh | string | – | [reply-model.mts:43](../../../backend/modules/chat-hub/domain/reply-model.mts#L43) | Đúng | Khung thử gửi `thu` |
| `max_tokens` | `maxOutputTokens` | number | 800 | [reply-model.mts:43](../../../backend/modules/chat-hub/domain/reply-model.mts#L43) | Sai lệch UI | Tối thiểu 600 |
| `${new Date()…}` ở Kho | Giờ máy | string | – | [erp.mts:60](../../../backend/modules/chat-hub/domain/erp.mts#L60) | Lỗi | Không đặt múi giờ, không phải giờ đồng bộ |
| `${s.ton}` | Bảng hàng | number | 0 | [erp.mts:59](../../../backend/modules/chat-hub/domain/erp.mts#L59) | Đúng | Thiếu tồn kho thì thành “HẾT HÀNG” |
| `${today}` | `day()` | YYYY-MM-DD | – | [ai-staff.mts:172](../../../backend/modules/chat-hub/domain/ai-staff.mts#L172) | Lỗi | Theo UTC |
| `${ai.ten}`, `${perms.ten}` | Mã | string | – | [ai-staff.mts:172](../../../backend/modules/chat-hub/domain/ai-staff.mts#L172) | Đúng | |
| `${task.moTa \|\| ""}` | Việc | string | rỗng | [ai-staff.mts:174](../../../backend/modules/chat-hub/domain/ai-staff.mts#L174) | Đúng | Dài dần sau mỗi lần làm lại |
| `${s.giaVon ?? "?"}` | Bảng hàng | number | `?` | [ai-staff.mts:41](../../../backend/modules/chat-hub/domain/ai-staff.mts#L41) | Đúng | |
| `${s.nhom}`, `${s.giaBan}` | Bảng hàng | string, number | không có | [ai-staff.mts:68](../../../backend/modules/chat-hub/domain/ai-staff.mts#L68) | Thiếu xử lý | Có thể in `undefined` |
| `{x.ton}` ở lịch đăng | Bảng hàng | – | – | [post-scheduler.mts:128](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L128) | Thiếu | Không cho biết hết hàng |
| `cf.chuDe` | API | string | “tuỳ bạn” | [post-scheduler.mts:136](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L136) | Không có UI | |
| `k.prompt` | API | string | TONE_GUIDE hoặc rỗng | [post-scheduler.mts:136](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L136) | Không có UI | Loại kênh lạ để trống sau dấu hai chấm |
| `brief`, `persona` Social | Cài đặt | string | bỏ khối | [javis.ts:34](../../../backend/modules/social/ai/javis.ts#L34) | Đúng | |
| `notes` | Bộ não | string | bỏ khối | [javis.ts:40](../../../backend/modules/social/ai/javis.ts#L40) | Sai phạm vi | Cắt 8.000 ký tự không báo |
| `where` | Loại tin | string | Messenger | [inbox.ts:416](../../../backend/modules/social/social/inbox.ts#L416) | Đúng một phần | Kênh khác Facebook và Zalo cũng thành “Messenger” |
| `{ten}`, `{tin_cu}` | Khách | string | “Khách” | [javis.ts:127](../../../backend/modules/social/ai/javis.ts#L127) | Rủi ro | Lấy chữ cuối của tên. AI có thể bỏ `{ten}`, mã không kiểm |
| `{product}` | Radar | string | rỗng | [marketing-radar.ts:124](../../../backend/modules/social/social/marketing-radar.ts#L124) | Đúng | `replace` coi `$&` trong tên là mẫu đặc biệt |
| `r?.product \|\| ""` | Radar | string | rỗng | [marketing-leads.ts:34](../../../backend/modules/social/social/marketing-leads.ts#L34) | Yếu | Ra dấu ngoặc kép trống |
| `ctx.phone` | Khách tiềm năng | string | bỏ dòng | [outreach-drafting.ts:142](../../../backend/modules/social/social/outreach-drafting.ts#L142) | Không cần | Dữ liệu cá nhân |
| `ctx.snippet` | Bài viết | string | bỏ dòng | [outreach-drafting.ts:143](../../../backend/modules/social/social/outreach-drafting.ts#L143) | Yếu | Chỉ 140 ký tự |
| `original` | Bài đăng | string | – | [prompt.ts:22](../../../backend/modules/social/ai/webchat/prompt.ts#L22) | Đúng | Chữ `>>>` trong bài đóng khối sớm |
| `duration` | Form | number | 35, 30 hoặc 90 | [script.controller.mts:93](../../../backend/modules/video-studio/controllers/script.controller.mts#L93) | Lệch | 10 và 15 giây |
| `${sheetCount}` | Mã | 1 | 1 | [storyboard.controller.mts:54](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L54) | Nhánh chết | |
| `refs` | Đường dẫn máy | string | rỗng | [agy.ts:222](../../../backend/modules/social/ai/agy.ts#L222) | Chấp nhận | Lộ tên thư mục người dùng cho nhà cung cấp |

## Kiểm tra giá trị bất thường

- Không thấy `[object Object]` trong các yêu cầu đã ghi. `ghi_nho` là object trong JSON, máy chủ tự chuyển thành chữ, không kiểm được.
- Không thấy `undefined` hoặc `null` trong các yêu cầu đã ghi với dữ liệu đủ trường. Chỗ có thể in `undefined` nằm ở bảng trên.
- `slice` cắt theo đơn vị UTF-16, có thể cắt đôi emoji ở cuối. Chưa gặp trong lần chạy.
- Tiếng Việt tổ hợp rời: tìm kiếm đã chuẩn hoá. Biểu thức `NEEDS_SOURCE` thì không, nên chữ gõ dạng tổ hợp rời cũng lọt như chữ không dấu. Đây là suy luận từ mã.
