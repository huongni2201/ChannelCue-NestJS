# ChannelCue · Đánh giá trước phát hành

> **Bản cũ, chỉ để tra cứu.** Viết ngày 24/12/2026 cho HEAD `5c1cd76`. Đến 30/12/2026 cả 16 lỗi đã được xử lý trong mã, xem [bảng trạng thái](#trạng-thái-ngày-30122026). Đường dẫn và số dòng bên dưới có thể không còn đúng.

## Trạng thái ngày 30/12/2026

Đối chiếu bằng cách đọc mã tại `f4fb944`, không chạy lại từng phép tái hiện cũ. Kết luận "hoãn phát hành" bên dưới không còn hiệu lực với 16 lỗi này.

|ID|Trạng thái|Nơi xử lý|
|---|---|---|
|P1-01|Đã sửa|`post-scheduler.mts` đọc lại bài và ghi dấu trước mỗi kênh|
|P1-02|Đã sửa|`marketing.ts` nhớ từng giờ đã chạy trong `firedSlots`|
|P1-03|Đã sửa|`queueBump` đọc lại lịch và tài khoản khi tới lượt|
|P1-04|Đã sửa|`generation-workflows.ts` bỏ kết quả AI khi nội dung đã đổi|
|P1-05|Đã sửa|`incoming.mts` bắt lỗi từng tin|
|P1-06|Đã sửa|`service.mts` nghe sự kiện `error` của tiến trình render|
|P2-07|Đã sửa|`post-scheduler.mts` chốt bài đã đủ kết quả|
|P2-08|Đã sửa|`post-scheduler.mts` chỉ vá token của tài khoản còn tồn tại|
|P2-09|Đã sửa|`marketing-bumps.ts` có bộ đếm ngày riêng `bumpDay`|
|P2-10|Đã sửa|`jobs.ts` khóa đủ tài khoản, kể cả chạy tay|
|P2-11|Đã sửa|`desktop/main.cjs` chờ lõi sẵn sàng, không chờ mọi module|
|P2-12|Đã sửa|`runNext` dừng khi `state.stopping`|
|P2-13|Không còn mã này|Đã xóa `render.controller.mts` ở `cb53343`|
|P2-14|Không còn chặn máy chủ|Cắt ảnh chạy bất đồng bộ. `execFileSync` chỉ còn trong tiến trình render riêng|
|P2-15|Đã sửa|`core.controller.mts` gọi `removeJobFiles` khi hủy việc chờ|
|P2-17|Đã sửa|`results.mts` coi mã thoát ngoài 1–255 là chưa biết|
|P2-18|Không phải lỗi|Vẫn chạy `npm run verify:release` trước khi phát hành|
|P3-16|Không còn mã này|Đã xóa `render.controller.mts` ở `cb53343`|

24/12/2026 · HEAD `5c1cd76` cùng thay đổi cục bộ · [Chi tiết](FINDINGS.md) · [Kế hoạch](REMEDIATION_PLAN.md) · [Phạm vi và kết quả chạy](REVIEW_COVERAGE.md)

**Hoãn phát hành để xử lý 6 lỗi P1.** Sau khi kiểm chứng 18 mục trên mã nguồn hiện tại, giữ 16 lỗi cần sửa. Ưu tiên các hành động có thể đi ngược quyết định của người dùng. ERP có thể tiếp tục gửi sau khi đổi lịch hoặc bỏ kênh, còn lịch úp bài có thể gửi lặp hoặc chạy sau khi xóa. Hủy hẳn bài ERP bằng `tt=huy` đã hoạt động đúng trong ca đối chứng.

## Thống kê sau kiểm chứng

Các ID được giữ nguyên để đối chiếu. Phân loại dưới đây thay thế thống kê của lượt review đầu. Các ca tái hiện dùng dữ liệu giả, chưa xác nhận đã ảnh hưởng khách hàng thật.

|Xử lý|Số mục|ID gốc|
|---|---:|---|
|P0|0|Không có bằng chứng|
|P1 · Sửa trước phát hành|6|P1-01 đến P1-06|
|P2 · Lên kế hoạch sửa|8|P2-07 đến P2-13 và P2-17|
|P3 · Ưu tiên thấp|2|P2-15 hạ mức và P3-16|
|Đo hiệu năng trước khi quyết định|1|P2-14|
|Loại khỏi danh sách lỗi sản phẩm|1|P2-18|

**P2-14** xác nhận tác vụ đồng bộ chặn luồng xử lý, chưa có số đo trễ trên ảnh thật. **P2-18** so sánh các bản HTML khác lần tạo. Sai khác byte là thật nhưng không đủ kết luận quy trình đóng gói sai. Chạy kiểm tra phát hành trên cùng bản nguồn.

## Mười ưu tiên

|Thứ tự|ID|Lý do|
|---:|---|---|
|1|P1-01|Ngừng gửi theo đích hoặc lịch đã thay đổi|
|2|P1-02|Ngăn bình luận lặp|
|3|P1-03|Không gửi từ lịch đã xóa hoặc đổi tài khoản|
|4|P1-04|Giữ nội dung người dùng vừa sửa|
|5|P1-05|Không để một tin lỗi chặn cả lô|
|6|P1-06|Cô lập lỗi tạo tiến trình render để giữ backend hoạt động|
|7|P2-09|Bảo đảm trần úp bài khi chạy song song và khi xóa lịch|
|8|P2-17|Giữ video hợp lệ khi công cụ kiểm tra lỗi|
|9|P2-10|Đảm bảo các job tôn trọng khóa tài khoản|
|10|P2-07|Chốt bài sau restart mà không gửi lại|

## Bảng đánh giá lịch sử của lượt review đầu

Điểm dưới đây thuộc lần review đầu. Kết quả 729 test và E2E chỉ áp dụng cho bản build khi đó. Lượt kiểm chứng này tập trung vào 18 phát hiện và không chấm lại toàn bộ dự án.

Điểm định tính cho phần đã kiểm. 9–10 cần bằng chứng vận hành đầy đủ, 7–8 có kiểm soát và test tốt nhưng còn giới hạn, 5–6 có lỗi đáng kể, dưới 5 còn trở ngại phát hành. N/A khi dữ liệu quá ít. Không dùng trung bình để quyết định phát hành.

|Hạng mục|Điểm /10|Nhận xét và bằng chứng|
|---|---:|---|
|Kiến trúc|7|Có biên module và lifecycle, tiến trình dùng chung chịu ảnh hưởng P2-14|
|Backend|6|Cơ chế nhận việc bền, P1-01 và P1-05 còn thiếu điều kiện khi xử lý|
|Frontend|6|Smoke qua, kịch bản có thể bị ghi đè P1-04|
|Cơ sở dữ liệu|7|Test migration cũ, chạy song song và rollback qua. P2-07 còn hở giữa hai lần ghi|
|Kiểm soát bảo mật|N/A|Đã đọc một số kiểm soát cục bộ, chưa đánh giá đủ kênh và môi trường triển khai|
|Hiệu năng|N/A|P2-14 xác nhận lời gọi đồng bộ, chưa đo tải|
|Độ tin cậy|5|P1-01 đến P1-06|
|Chất lượng mã|6|Có strict, còn kiểu rộng ở marketing-bumps và incoming, nhiều bước ghi trạng thái rời nhau|
|Kiểm thử|7|729 test và E2E qua, thiếu ca sửa khi đang gửi và lỗi công cụ con|
|Bảo trì|6|Có quy tắc theo module, vòng đời render phân tán P2-12/15|
|Desktop|5|Có khóa một phiên, còn P2-11, cần kiểm tra gói cùng bản nguồn|
|UX/UI|6|Mobile và khôi phục lỗi qua smoke, P1-04 và P3-16|
|Sẵn sàng phát hành|4|Còn P1, chưa xác nhận được gói đồng nhất|

## Nợ kỹ thuật

- Ngay trước phát hành, sửa các P1 đã xác nhận, kiểm tra hồi quy lỗi spawn và xác nhận lại gói desktop.
- Làm sớm phần nhận việc theo tài khoản, ghi bền từng lượt, phục hồi sau restart và quản lý file tạm.
- Có thể hoãn sửa thông báo số việc chờ. Gom mã kết thúc render khi có kiểm thử vòng đời.
- Chưa có dữ liệu chứng minh cần viết lại scheduler, đổi hệ quản trị cơ sở dữ liệu hoặc chia máy chủ thành nhiều dịch vụ.
