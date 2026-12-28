# Nhật ký và tiến độ việc chạy lâu

## Mục đích

Người dùng nhìn vào là biết app đang làm gì, tới đâu, lỗi ở đâu. Ví dụ đã gặp: bài 20 nhóm hiện "Đang đăng" hơn 6 phút, trong khi AI đang viết lại từng bản và không ghi dòng nào.

## Cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| A. Chỉ thêm log cho đăng bài | Nhanh | Việc khác vẫn mù |
| **B. Một cơ chế tiến độ chung trên logger sẵn có (đã chọn)** | Mọi việc dài báo cùng một kiểu, không thêm thư viện | Sửa nhiều chỗ |
| C. pino + OpenTelemetry | Chuẩn cho nhiều máy chủ | Thừa cho app một máy, vẫn phải tự viết phần tiến độ |

## Thiết kế

### 1. Một hàm chung: `backend/infrastructure/activity.ts`

```ts
const run = startActivity("social:publish", { ref: post.id, title: "«DUY NHẤT 2 TOUR…»", total: 20 });
run.step("Đang viết lại bằng AI", 7);
run.step("Đang đăng: Tour Du Lịch Sapa", 3);
run.fail("Không thấy ô viết bài");   // lỗi một bước, việc vẫn chạy tiếp
run.end("17 đã đăng, 3 lỗi");
```

- Mỗi lần gọi ghi một dòng log qua `createLogger`, kèm `meta: { run, ref, done, total, ms }`. `run` là mã riêng của lượt chạy, `ref` là mã bài/việc.
- Việc đang chạy giữ trong bộ nhớ: bước hiện tại, x/y, lúc bắt đầu bước. Không lưu DB: tắt app thì việc cũng dừng.
- Kết thúc bằng `end`, kể cả khi ném lỗi (`try/finally`), để không còn việc "ma".

### 2. Giao diện

- Trạng thái chung trả thêm `activities`. Giao diện đã hỏi trạng thái định kỳ nên không thêm kênh mới.
- Thẻ bài đang đăng hiện: `Đang viết lại bằng AI 7/20 · 40s`, `Đang đăng nhóm 3/20: Tour Du Lịch Sapa · 1p10s`, `Nghỉ trước nhóm kế 45s`.
- Trang Nhật ký: khối "Đang chạy" ở đầu; bấm một việc hoặc một mã để lọc đúng các dòng của nó; lỗi hiện nguyên câu, có tên bước.

### 3. Giảm nhiễu

Cùng một dòng `warn`/`error` lặp lại trong 1 giờ thì chỉ ghi lần đầu. Hết giờ, lần kế ghi kèm "(đã lặp N lần)". Áp dụng ngay trong logger.

## Thứ tự làm

1. **Đợt 1:** hàm chung, đăng bài (viết lại AI, từng nơi, nghỉ giữa nơi, bình luận đầu), thẻ bài, trang Nhật ký, gộp lỗi lặp.
2. **Đợt 2:** video, chiến dịch và quét, hộp thư, hội đồng AI, nhắn khách hàng loạt.

Mỗi đợt có test cho hàm chung, gộp lỗi lặp và thứ tự bước của đăng bài (dùng `io` giả, không mở Facebook).

## Không làm

- Không thêm thư viện log, không gửi log ra ngoài máy.
- Không đổi cách đăng bài. Việc dừng sớm khi hết phiên đăng nhập (lượt 19:35 lỗi liền 16 nhóm) là thay đổi hành vi, tách riêng.
- Không đổi định dạng tệp log hiện có.

## Để người làm quyết

Tên trường, cách bố trí khối "Đang chạy", việc nào ở đợt 2 làm trước.
