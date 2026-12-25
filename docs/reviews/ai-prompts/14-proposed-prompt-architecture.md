# 14. Kiến trúc prompt đề xuất

Nguyên tắc: giữ cấu trúc hiện có, chỉ thêm chỗ dùng chung. Không cần thư viện mới, không cần dịch vụ quản lý prompt.

## Cấu trúc yêu cầu cuối

```text
1. Vai trò và giọng             cố định theo cấu hình
2. Quy tắc bắt buộc của hệ thống cố định trong mã, có phiên bản
3. Thông tin cửa hàng, có nhãn   cấu hình
4. Điều không được nói           cấu hình, không bao giờ bị cắt
5. Quy tắc dùng dữ liệu          cố định: Kho > tài liệu; đơn hàng theo ERP
6. Định dạng đầu ra              cố định theo tính năng
--- phần thay đổi theo lượt ---
7. [KHO] sản phẩm khớp, giờ đồng bộ
8. [ĐƠN HÀNG] trạng thái do mã đọc
9. [TÀI LIỆU: tên, ngày]
10. [KHÁCH] bộ nhớ đã kiểm
11. Lịch sử, có nhãn bot, nhân viên, tin nhắc
12. Tin hiện tại, bọc riêng; link khách gửi là khối riêng
```

Phần cố định đứng trước, phần thay đổi đứng sau. Cách này dễ đọc, dễ so phiên bản, và để ngỏ khả năng dùng bộ đệm prompt nếu nhà cung cấp hỗ trợ (chưa kiểm chứng với từng nhà cung cấp).

## Mười hai nhóm trách nhiệm

| Nhóm | Chủ sở hữu | Nơi đặt đề xuất |
|---|---|---|
| 1. Vai trò | Chủ shop | `persona` hiện có |
| 2. Quy tắc hệ thống | Mã | Hằng số trong tệp prompt chung |
| 3. Hồ sơ | Chủ shop | `formatBusinessProfile` |
| 4. Điều cấm | Chủ shop | Như trên, ngân sách riêng |
| 5. Quyền ưu tiên dữ liệu | Mã | Lọc trước khi gửi, một câu nhắc |
| 6. Kho | Mã | `findProducts` |
| 7. Đơn hàng | Mã | Kết quả của `createPendingOrder` |
| 8. Tài liệu | Kho tri thức | `search`, thêm nhãn và đối tượng đọc |
| 9. Bộ nhớ khách | Mã | `rememberCustomer`, danh sách khoá |
| 10. Lịch sử | Mã | `loadHistory` theo ID |
| 11. Định dạng đầu ra | Từng tính năng | Tại chỗ, kiểm bằng mã |
| 12. Chuyển đổi theo nhà cung cấp | Adapter | `askWebChatMessages`, `agy.ts`, `askAiJson` |

## Thay đổi cụ thể, nhỏ nhất trước

| Yêu cầu | Đề xuất | Dùng lại |
|---|---|---|
| Bộ dựng chung | Một tệp trong `backend/infrastructure/` (cạnh `video-prompt.ts`), hai hàm: `formatBusinessProfile(profile)` và `dataBlock(label, text)`. `dataBlock` xử lý dấu đóng khối trong dữ liệu | `video-prompt.ts` đã là mẫu cho cách này |
| Quản lý tập trung | Giữ prompt cạnh tính năng, danh mục ở [01](01-prompt-inventory.md). Không gom hết vào một tệp | – |
| Tách cố định và thay đổi | Hàm trả `{ system, user }` | `ChatMessage` |
| Quy tắc ưu tiên | Mã loại giá trái bảng hàng trước, prompt chỉ nhắc | `findProducts` |
| Chèn có điều kiện | Không có đơn thì không có khối đơn | – |
| Ngân sách token | Trần theo khối bằng ký tự như hiện nay, thêm quy tắc không cắt khối 2, 4, 5, 6 | `MAX_CHARS` |
| Phiên bản | Hằng số `PROMPT_VERSION` trong từng tệp, ghi vào sổ dùng AI | `recordAiUsage` cần thêm trường |
| Xem trước | Hàm dựng prompt tách khỏi hàm gửi, UI gọi hàm dựng | [16](16-prompt-inspector-design.md) |
| Gỡ lỗi | Ghi phiên bản, độ dài từng khối, tên nguồn. Không ghi nội dung | Nhật ký hiện có |
| Test hồi quy | Test chuỗi cho từng bộ dựng, 25 ca ở [13](13-scenario-evaluation.md) | `node:test` |
| Quay lui | Persona: giữ một bản trước trong cấu hình. Prompt trong mã: Git | – |
| Nhiều nhà cung cấp | Bộ dựng cho ra vai, adapter quyết định cách nối | Đã có sẵn ranh giới này |

## Với RevidAPI

Đường ngắn hạn: giữ `/kenh-chat/tra-loi`, đưa cấu trúc trên vào `vai_tro` và nhãn vào `doan`. Không cần đổi máy chủ, nhưng thứ tự cuối vẫn do máy chủ quyết định.

Đường dài hạn: `/v1/chat/completions`, repo giữ toàn bộ prompt. Đổi lại phải tự lo quy tắc chống bịa, cách nhìn ảnh và định dạng `[[NHO]]` mà máy chủ đang làm. Chỉ chuyển sau khi chạy bộ 25 ca trên cả hai đường và so kết quả.

## Chưa nên làm

Kho prompt trong DB, trình soạn prompt cho người dùng, thử A/B, ngôn ngữ mẫu riêng. Repo chưa có nhu cầu nào chứng minh cần chúng.
