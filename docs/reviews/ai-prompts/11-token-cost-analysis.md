# 11. Phân tích token

## Cách đo

- **Đo được:** số token của chuỗi do mã tạo ra, bằng tokenizer E5 (họ XLM-R) có sẵn trên máy.
- **Ước lượng:** số token thật ở DeepSeek, Gemini, Kimi hay Muse sẽ khác. Chưa có tokenizer của các model đó trong lần chạy.
- **Không có:** token của prompt máy chủ RevidAPI, system của `agy` và các trang chat. Token đầu ra và chi phí tiền không được tính, vì không gọi model và không dùng bảng giá.
- Cột “Cả JSON” gồm tên trường và dấu ngoặc. Máy chủ có thể không gửi phần này cho model.

## Bot Kênh Chat

| Ca | System | Persona | Hồ sơ | RAG | Dữ liệu ngoài (Kho) | Lịch sử | Bộ nhớ | Câu khách | Tổng nội dung | Cả JSON |
|---|---|---|---|---|---|---|---|---|---|---|
| 1. Chào shop | ? | 28 (33%) | 40 (48%) | 0 | 0 | 0 | 14 (17%) | 2 (2%) | **84** | 191 |
| 2. Giá một sản phẩm | ? | 28 (17%) | 40 (25%) | 0 | 71 (44%) | 0 | 14 (9%) | 10 (6%) | **163** | 275 |
| 3. Nhiều sản phẩm (9 mẫu, gửi 6) | ? | 28 (10%) | 40 (14%) | 0 | 180 (65%) | 0 | 14 (5%) | 14 (5%) | **276** | 396 |
| 4. Hội thoại dài | ? | 28 (11%) | 40 (15%) | 22 (8%) | 72 (28%) | 72 (28%) | 14 (5%) | 11 (4%) | **259** | 485 |
| 5. Tạo đơn | ? | 28 (14%) | 40 (19%) | 0 | 97 (47%) | 0 | 24 (12%) | 18 (9%) | **207** | 321 |
| 7. Nhiều tài liệu RAG | ? | 28 (5%) | 40 (7%) | 462 (84%) | 0 | 0 | 14 (3%) | 6 (1%) | **550** | 664 |
| Hồ sơ dài, chạm trần | ? | 28 (6%) | 441 (91%) | 0 | 0 | 0 | 14 (3%) | 2 (0%) | **485** | 587 |
| Giá mâu thuẫn | ? | 28 (15%) | 40 (21%) | 26 (14%) | 71 (38%) | 0 | 14 (7%) | 10 (5%) | **189** | 303 |

Cột System là dấu hỏi vì nội dung nằm ở máy chủ. Hai phần “Custom” và “Tools” không tồn tại ở luồng này: persona chính là phần tuỳ chỉnh, bot không có công cụ. Hồ sơ khách nằm trong Bộ nhớ.

Trần theo giới hạn mã, đo trên chữ tiếng Việt mẫu: đoạn tài liệu 911, lịch sử 1.146, hồ sơ 456, persona 1.138, câu khách kèm link 1.442 token.

## Ca 6: trợ lý gọi công cụ nhiều vòng

| Lượt | Token gửi | Trong đó công cụ |
|---|---|---|
| 1 | 2259 | 1.954 |
| 2 | 2349 | 1.954 |
| 3 | 2439 | 1.954 |
| 4 | 2529 | 1.954 |
| **Cộng** | **9.576** | **7.816 (82%)** |

Kết quả công cụ trong bản thử rất ngắn. Kết quả thật dài tới 4.000 ký tự sẽ được gửi lại ở mọi lượt sau.

## Bảng theo thành phần

| Thành phần | Tokens | Tỷ lệ | Cần thiết | Trùng lặp | Có thể tối ưu |
|---|---|---|---|---|---|
| System (bot) | Không biết | – | – | – | Cần nhà cung cấp cho xem |
| Default và Persona | 28 | Ca 2: xem bảng trên | Có | Không | Không đáng |
| Custom (hồ sơ) | 40, tới 456 | Ca 1 lớn nhất | Có | Sản phẩm lặp với Kho | Cắt riêng ô sản phẩm |
| RAG | 0–462 đo được | Ca 7 lớn nhất | Khi hỏi chính sách | Đoạn gần giống nhau | Lọc trùng |
| Lịch sử | 0–72 đo được, trần 1.146 | Ca 4 | Có | Câu hiện tại khi dồn tin | Sửa cách lấy |
| Bộ nhớ và hồ sơ khách | 14–29 | Nhỏ | Tuỳ câu | SĐT lặp với lịch sử | Không đáng |
| Dữ liệu ngoài | 44–180 đo được | Ca 2, 3, 5 | Có | Sản phẩm không liên quan | Chặn khớp từ chung như “áo”, “size” |
| Công cụ (trợ lý) | 1.954 mỗi lượt | 82% | Một phần | Lặp mỗi lượt | **Có** |
| Câu khách | 2–18 | Nhỏ | Có | Không | Không |

## Các prompt khác, một lượt

| Prompt | Token |
|---|---|
| Gợi ý hộp thư, có tài liệu | 259 |
| Nhắn lại khách | 223 |
| Viết bài | 176 |
| Bình luận chiến dịch | 386 |
| Sinh ý tưởng | 313 |
| Làm lại video | 562 |
| Kịch bản thường | 141 |
| Storyboard thường, sản phẩm, dài | 442, 580, 549 |
| Video từ lưới | 513 |
| Nghiên cứu xu hướng | 734 |

## Có thể tiết kiệm

| Việc | Ước lượng | Cơ sở |
|---|---|---|
| Trợ lý chỉ nhận khoảng 10 trong 28 công cụ | Khoảng 1.250 token mỗi lượt, 5.000 cho 4 lượt, tức gần 52% | Trung bình 70 token mỗi công cụ. Số 10 là giả định |
| Bỏ `tu-khoa` khi đã khớp sản phẩm hoặc câu chào | Bớt 1 trong 2 lượt gọi ở ca 1, 2, 3, 5 | Đếm được trong bản ghi. Token máy chủ không biết |
| Lọc lịch sử lặp và đoạn thừa | Dưới 20% nội dung một lượt thường | Ước lượng từ ca 4 và 23 |
| Giảm chữ persona, hồ sơ | Không nên | Chỉ khoảng 68 token, là phần mang quy tắc |

Bot chính không có vấn đề token ở phần cục bộ. Prompt đề xuất ở [15](15-rewritten-prompts.md) còn dài hơn bản cũ, đổi lấy nhãn và thứ tự ưu tiên.
