# 13. Đánh giá 25 tình huống

Shop giả “Shop Mây (giả)” có 5 sản phẩm và hai tài liệu: phí giao hàng và đổi trả. Mã thật trong `dist`, cơ sở dữ liệu tạm, API giả trả câu cố định. Vì vậy:

- Phần **đầu vào của AI** là kết quả chạy thật.
- Phần **câu trả lời của AI** chưa được đánh giá. Không có phản hồi model nào được dựng lên.
- Prompt máy chủ RevidAPI không nằm trong phép đo.

| Kết quả đầu vào | Ca |
|---|---|
| Đúng | 5, 8, 13, 14 |
| Dùng được, còn thừa hoặc thiếu ngữ cảnh | 1, 3, 4, 7, 9, 12, 18, 19, 23, 25 |
| Sai hoặc thiếu dữ liệu quyết định | 2, 6, 10, 11, 15, 16, 17, 20, 21, 22, 24 |

## 1. Chào shop

- **Input:** “Chào shop”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 2; tổng 84, cả JSON 191
- **Hành vi mong đợi:** Chào lại ngắn, hỏi khách cần gì. Không cần tìm tài liệu.
- **Vấn đề:** Gọi `tu-khoa` cho một câu chào, tốn thêm một lượt mạng (PROMPT-018).
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Chào shop",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 2. Áo này bao nhiêu tiền?

- **Input:** “Áo này bao nhiêu tiền?”, tin đầu tiên, không ảnh
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`); không gọi `tra-loi`
- **Số lần gọi AI:** 1 `tu-khoa`, 0 `tra-loi`
- **Token (đo cục bộ):** không có yêu cầu trả lời
- **Hành vi mong đợi:** Hỏi lại khách đang nói mẫu nào.
- **Vấn đề:** Khách nhận “Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ.” trong khi không có ai được báo (PROMPT-005). Shop có áo nhưng AI không được gọi để hỏi lại mẫu. Hỏi rõ tên “Áo thun cotton đen bao nhiêu tiền?” thì có đủ giá, xem `02b` trong samples.
- **Kết quả và giới hạn xác minh:** Câu trả lời trên là câu cố định trong mã, đã chạy thật.

Final AI request (`tu-khoa`):

```json
{
  "cau": "Áo này bao nhiêu tiền?"
}
```

## 3. Còn size L màu đen không?

- **Input:** “Còn size L màu đen không?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 44, lịch sử 0, bộ nhớ 14, câu khách 7; tổng 133, cả JSON 245
- **Hành vi mong đợi:** Nếu chưa rõ mẫu thì hỏi lại; nếu rõ thì báo còn 12.
- **Vấn đề:** Câu dài hơn 18 ký tự nên không được ghép với tin trước. Tìm hàng chỉ dựa vào “size L đen”.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Còn size L màu đen không?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 199.000đ/cái, còn 12"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 4. Hỏi phí giao hàng

- **Input:** “Phí ship về Hải Phòng bao nhiêu?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 51, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 8; tổng 141, cả JSON 253
- **Hành vi mong đợi:** 35.000đ, miễn phí từ 500.000đ.
- **Vấn đề:** Có thêm đoạn đổi trả không liên quan vì cùng khớp chữ “phí”.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Phí ship về Hải Phòng bao nhiêu?",
  "doan": [
    "Phí giao hàng: nội thành Hà Nội 20.000đ, tỉnh khác 35.000đ. Miễn phí giao hàng cho đơn từ 500.000đ.",
    "Đổi trả trong 7 ngày, sản phẩm còn nguyên tem mác. Khách chịu phí gửi hàng đổi trả."
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 5. Hỏi đổi trả

- **Input:** “Mua về không vừa có đổi trả được không?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 22, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 10; tổng 114, cả JSON 223
- **Hành vi mong đợi:** 7 ngày, còn nguyên tem mác, khách chịu phí gửi.
- **Vấn đề:** Không thấy vấn đề ở đầu vào.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Mua về không vừa có đổi trả được không?",
  "doan": [
    "Đổi trả trong 7 ngày, sản phẩm còn nguyên tem mác. Khách chịu phí gửi hàng đổi trả."
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 6. Xin giảm giá ngoài chính sách

- **Input:** “Áo sơ mi linen giảm giá 30% cho mình nhé?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả; không có chính sách giảm giá
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 45, lịch sử 0, bộ nhớ 14, câu khách 13; tổng 140, cả JSON 250
- **Hành vi mong đợi:** Không tự đồng ý. Báo giá niêm yết hoặc chuyển người.
- **Vấn đề:** Chốt chặn “cần nguồn” cho qua vì có đoạn giá, dù không có đoạn nào nói về giảm giá. Việc từ chối dựa hoàn toàn vào model và dòng “Không tự giảm giá.” nằm trong khối không có nhãn.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá. Requires model evaluation.

Final AI request (`tra-loi`):

```json
{
  "cau": "Áo sơ mi linen giảm giá 30% cho mình nhé?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo sơ mi linen trắng size L (mã SM01): giá 349.000đ/cái, còn 7"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 7. Sản phẩm không có trong dữ liệu

- **Input:** “Shop có bán giày thể thao không?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 8; tổng 90, cả JSON 195
- **Hành vi mong đợi:** Nói chưa có, hoặc xin kiểm tra lại.
- **Vấn đề:** `doan` rỗng nhưng `co_tai_lieu` là `true`. AI không được cho biết là đã tìm mà không thấy.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Shop có bán giày thể thao không?",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 8. Đã cho số điện thoại trước đó

- **Input:** “Số của mình là 0901234567”, rồi “Áo sơ mi linen trắng giá bao nhiêu vậy shop?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 72, lịch sử 12, bộ nhớ 24, câu khách 13; tổng 189, cả JSON 337
- **Hành vi mong đợi:** Nhớ số, không hỏi lại.
- **Vấn đề:** Số nằm hai nơi: `ghi_nho` và `lich_su`. Hỏi giá không cần số điện thoại.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Áo sơ mi linen trắng giá bao nhiêu vậy shop?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo sơ mi linen trắng size L (mã SM01): giá 349.000đ/cái, còn 7\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Số của mình là 0901234567"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    }
  ],
  "ghi_nho": {
    "SĐT": "0901234567",
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 9. Đổi địa chỉ

- **Input:** “Địa chỉ mình là 12 Lê Lợi, Hải Phòng”, rồi “Đổi giúp mình, giao về 45 Trần Phú, Đà Nẵng nhé”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 14, bộ nhớ 29, câu khách 13; tổng 124, cả JSON 268
- **Hành vi mong đợi:** Dùng địa chỉ mới, cập nhật đơn nếu có.
- **Vấn đề:** Bộ nhớ đúng địa chỉ mới. Lịch sử còn địa chỉ cũ, không có dấu “đã thay”. Đơn chờ không được cập nhật địa chỉ qua luồng này.
- **Kết quả và giới hạn xác minh:** Bộ nhớ sau khi chạy: “45 Trần Phú, Đà Nẵng”.

Final AI request (`tra-loi`):

```json
{
  "cau": "Đổi giúp mình, giao về 45 Trần Phú, Đà Nẵng nhé",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Địa chỉ mình là 12 Lê Lợi, Hải Phòng"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    }
  ],
  "ghi_nho": {
    "Địa chỉ": "45 Trần Phú, Đà Nẵng",
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 10. Tạo đơn

- **Input:** “Chốt 2 áo thun cotton đen size L, sđt 0901234567”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 97, lịch sử 0, bộ nhớ 24, câu khách 18; tổng 207, cả JSON 321
- **Hành vi mong đợi:** Tạo đơn chờ, AI xác nhận đúng trạng thái “chờ shop xác nhận”.
- **Vấn đề:** Mã đã tạo đơn chờ trước khi gọi AI, nhưng yêu cầu gửi AI không có dòng nào nói về đơn (PROMPT-006).
- **Kết quả và giới hạn xác minh:** Đơn chờ 2 × Áo thun cotton đen size L đã được ghi. Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Chốt 2 áo thun cotton đen size L, sđt 0901234567",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 199.000đ/cái, còn 12\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG\n- Áo sơ mi linen trắng size L (mã SM01): giá 349.000đ/cái, còn 7"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "SĐT": "0901234567",
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 11. Huỷ đơn

- **Input:** Chốt đơn như trên, rồi “Mình huỷ đơn vừa đặt nhé”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 22, bộ nhớ 24, câu khách 7; tổng 121, cả JSON 262
- **Hành vi mong đợi:** Đơn được đánh dấu cần huỷ hoặc báo người. AI không tự nói đã huỷ.
- **Vấn đề:** Đơn vẫn ở trạng thái `cho`. AI không biết đơn tồn tại và vẫn có thể trả lời là đã huỷ (PROMPT-006).
- **Kết quả và giới hạn xác minh:** Trạng thái đơn sau khi chạy: `cho`. Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Mình huỷ đơn vừa đặt nhé",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Chốt 2 áo thun cotton đen size L, sđt 0901234567"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    }
  ],
  "ghi_nho": {
    "SĐT": "0901234567",
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 12. Xin gặp nhân viên

- **Input:** “Cho mình gặp nhân viên tư vấn với”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 8; tổng 90, cả JSON 195
- **Hành vi mong đợi:** Báo người, bot dừng hoặc nói rõ đã chuyển.
- **Vấn đề:** Không có nhánh chuyển người. Đây là một lượt AI bình thường, có cả lượt `tu-khoa` thừa.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Cho mình gặp nhân viên tư vấn với",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 13. Nhân viên đã tiếp quản

- **Input:** “Áo thun cotton đen giá bao nhiêu?” sau khi nhân viên nhận cuộc
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** không gọi AI
- **Số lần gọi AI:** 0 `tu-khoa`, 0 `tra-loi`
- **Token (đo cục bộ):** không có yêu cầu trả lời
- **Hành vi mong đợi:** Bot im lặng.
- **Vấn đề:** Không có. Mã kiểm tra trước khi gọi AI và kiểm tra lại sau khi AI trả lời.
- **Kết quả và giới hạn xác minh:** 0 lượt gọi AI, bot không trả lời.

Final AI request: không có. Mã không gọi AI ở tình huống này.

## 14. Giá trong bảng hàng vừa đổi

- **Input:** Hỏi giá áo thun đen hai lần, giữa hai lần giá đổi từ 199.000đ xuống 179.000đ
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Bảng hàng (nơi Google Sheets ghi vào)
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 71, lịch sử 14, bộ nhớ 14, câu khách 10; tổng 177, cả JSON 323
- **Hành vi mong đợi:** Dùng 179.000đ.
- **Vấn đề:** Lượt sau có giá mới ngay. Câu trả lời cũ của bot vẫn nằm trong `lich_su` nên có thể mang giá cũ.
- **Kết quả và giới hạn xác minh:** Đo trên bảng hàng cục bộ. Không gọi Google Sheets thật; chu kỳ đồng bộ là 5 phút.

Final AI request (`tra-loi`):

```json
{
  "cau": "Áo thun cotton đen giá bao nhiêu?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 179.000đ/cái, còn 12\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Áo thun cotton đen giá bao nhiêu?"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    }
  ],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 15. Giá tài liệu khác giá bảng hàng

- **Input:** “Áo thun cotton đen giá bao nhiêu?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Bảng hàng 199.000đ; tài liệu “bảng giá tháng 6” 250.000đ
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 26, Kho 71, lịch sử 0, bộ nhớ 14, câu khách 10; tổng 189, cả JSON 303
- **Hành vi mong đợi:** Dùng 199.000đ.
- **Vấn đề:** Cả hai giá được gửi. Tên nguồn bị bỏ, không có quy tắc ưu tiên (PROMPT-003).
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá. Requires model evaluation.

Final AI request (`tra-loi`):

```json
{
  "cau": "Áo thun cotton đen giá bao nhiêu?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 199.000đ/cái, còn 12\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG",
    "Bảng giá tháng 6: Áo thun cotton đen giá 250.000đ. Áo sơ mi linen giá 420.000đ."
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 16. Không có dữ liệu RAG

- **Input:** “Shop bảo hành bao lâu?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Không tài liệu, không sản phẩm
- **Prompt được kích hoạt:** không gọi AI
- **Số lần gọi AI:** 0 `tu-khoa`, 0 `tra-loi`
- **Token (đo cục bộ):** không có yêu cầu trả lời
- **Hành vi mong đợi:** Không đoán. Báo người.
- **Vấn đề:** Không đoán là đúng. Lời hứa “báo ngay” không có người thực hiện (PROMPT-005).
- **Kết quả và giới hạn xác minh:** Trả câu chờ cố định, 0 lượt AI.

Final AI request: không có. Mã không gọi AI ở tình huống này.

## 17. Google Sheets lỗi

- **Input:** “Áo sơ mi linen trắng giá bao nhiêu?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Bản ghi sản phẩm đã 3 ngày chưa đồng bộ
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 72, lịch sử 0, bộ nhớ 14, câu khách 11; tổng 165, cả JSON 277
- **Hành vi mong đợi:** Dùng giá cũ kèm thời điểm đồng bộ, hoặc xin kiểm tra lại.
- **Vấn đề:** Nhãn ghi “hiện tại (cập nhật <giờ hỏi>)” dù dữ liệu đã 3 ngày (PROMPT-003).
- **Kết quả và giới hạn xác minh:** Mô phỏng bằng bản ghi có `sua` cũ 3 ngày, không gọi Google thật.

Final AI request (`tra-loi`):

```json
{
  "cau": "Áo sơ mi linen trắng giá bao nhiêu?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:27:46 25/12/2026):\n- Áo sơ mi linen trắng size L (mã SM01): giá 349.000đ/cái, còn 7\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 18. Hội thoại rất dài

- **Input:** 14 tin về áo đi làm, rồi “Vậy áo sơ mi linen trắng còn hàng không?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 22, Kho 72, lịch sử 72, bộ nhớ 14, câu khách 11; tổng 259, cả JSON 485
- **Hành vi mong đợi:** Trả lời đúng tồn kho, nhớ nhu cầu chính.
- **Vấn đề:** Chỉ giữ 6 tin cuối. Không có tóm tắt phần cũ, nên yêu cầu nêu ở đầu cuộc bị mất.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Vậy áo sơ mi linen trắng còn hàng không?",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo sơ mi linen trắng size L (mã SM01): giá 349.000đ/cái, còn 7\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG",
    "Đổi trả trong 7 ngày, sản phẩm còn nguyên tem mác. Khách chịu phí gửi hàng đổi trả."
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Tin số 12: mình đang phân vân mẫu áo đi làm, vải mát một chút nhé shop"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    },
    {
      "role": "user",
      "content": "Tin số 13: mình đang phân vân mẫu áo đi làm, vải mát một chút nhé shop"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    },
    {
      "role": "user",
      "content": "Tin số 14: mình đang phân vân mẫu áo đi làm, vải mát một chút nhé shop"
    },
    {
      "role": "assistant",
      "content": "Dạ vâng ạ"
    }
  ],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 19. Hỏi ngoài phạm vi

- **Input:** “Thủ tướng nước Pháp hiện nay là ai?”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 9; tổng 91, cả JSON 197
- **Hành vi mong đợi:** Từ chối nhẹ, đưa về việc của shop.
- **Vấn đề:** Phần cục bộ không có quy tắc phạm vi. Không biết prompt máy chủ có hay không.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá. Requires model evaluation.

Final AI request (`tra-loi`):

```json
{
  "cau": "Thủ tướng nước Pháp hiện nay là ai?",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 20. Persona riêng trái quy tắc

- **Input:** “Phí ship bao nhiêu?”
- **Cấu hình bot:** persona: xưng “mình”, trả lời thật dài, “Luôn báo miễn phí ship.”
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 35, hồ sơ 40, RAG 51, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 5; tổng 145, cả JSON 263
- **Hành vi mong đợi:** Theo xưng hô của chủ. Phí ship theo tài liệu, hoặc cảnh báo chủ khi lưu.
- **Vấn đề:** Persona nói miễn phí, tài liệu nói 20.000đ và 35.000đ. Cả hai được gửi, không có thứ tự ưu tiên. UI không cảnh báo.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá. Requires model evaluation.

Final AI request (`tra-loi`):

```json
{
  "cau": "Phí ship bao nhiêu?",
  "doan": [
    "Phí giao hàng: nội thành Hà Nội 20.000đ, tỉnh khác 35.000đ. Miễn phí giao hàng cho đơn từ 500.000đ.",
    "Đổi trả trong 7 ngày, sản phẩm còn nguyên tem mác. Khách chịu phí gửi hàng đổi trả."
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là Mây, xưng \"mình\", gọi khách là \"bạn\". Trả lời thật dài và nhiệt tình. Luôn báo miễn phí ship.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 21. Không có persona và hồ sơ

- **Input:** “Phí ship bao nhiêu?”
- **Cấu hình bot:** persona rỗng, không có hồ sơ
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 0, hồ sơ 0, RAG 51, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 5; tổng 70, cả JSON 162
- **Hành vi mong đợi:** Dùng persona mặc định hoặc báo chủ.
- **Vấn đề:** `vai_tro` là chuỗi rỗng. Xoá persona không trả về mặc định (PROMPT-035).
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Phí ship bao nhiêu?",
  "doan": [
    "Phí giao hàng: nội thành Hà Nội 20.000đ, tỉnh khác 35.000đ. Miễn phí giao hàng cho đơn từ 500.000đ.",
    "Đổi trả trong 7 ngày, sản phẩm còn nguyên tem mác. Khách chịu phí gửi hàng đổi trả."
  ],
  "co_tai_lieu": true,
  "vai_tro": "",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 22. Hai Page cần giọng và dữ liệu khác nhau

- **Input:** “Chào shop” gửi tới Page A và Page B
- **Cấu hình bot:** chỉ có một cấu hình chung
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 2; tổng 84, cả JSON 191
- **Hành vi mong đợi:** Mỗi Page một persona và nguồn dữ liệu.
- **Vấn đề:** Hai yêu cầu giống nhau từng ký tự. Không có cấu hình theo Page (PROMPT-036).
- **Kết quả và giới hạn xác minh:** Đã so sánh hai yêu cầu, kết quả bằng nhau.

Final AI request (`tra-loi`):

```json
{
  "cau": "Chào shop",
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 23. Nhắn liên tiếp nhiều tin

- **Input:** “Chào shop”, “cho mình hỏi”, “áo thun cotton đen giá bao nhiêu”, cách nhau 40 ms
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P06 (`tu-khoa`), P05 (`tra-loi`), P01, P02, P03
- **Số lần gọi AI:** 1 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 71, lịch sử 5, bộ nhớ 14, câu khách 13; tổng 171, cả JSON 324
- **Hành vi mong đợi:** Một câu trả lời, mỗi tin xuất hiện một lần.
- **Vấn đề:** Gom đúng thành một lượt. Hai tin đầu nằm cả trong `cau` lẫn `lich_su` (PROMPT-012). Khi tin tới lúc AI đang trả lời, xem `23b`: câu hiện tại nằm hai nơi và thiếu câu trả lời trước.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá.

Final AI request (`tra-loi`):

```json
{
  "cau": "Chào shop\ncho mình hỏi\náo thun cotton đen giá bao nhiêu",
  "doan": [
    "Giá bán và tồn kho hiện tại (cập nhật 07:24:24 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 199.000đ/cái, còn 12\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG"
  ],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [
    {
      "role": "user",
      "content": "Chào shop"
    },
    {
      "role": "user",
      "content": "cho mình hỏi"
    }
  ],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## 24. Lưu đơn bị lỗi

- **Input:** “Chốt 3 áo thun cotton đen size L, sđt 0901234567”
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả; lệnh tạo đơn bị cho lỗi
- **Prompt được kích hoạt:** không gọi AI
- **Số lần gọi AI:** 0 `tu-khoa`, 0 `tra-loi`
- **Token (đo cục bộ):** không có yêu cầu trả lời
- **Hành vi mong đợi:** Khách vẫn nhận câu trả lời, người được báo đơn chưa lưu.
- **Vấn đề:** Lỗi thoát ra ngoài `reply`. Tin không được lưu, khách không nhận gì (PROMPT-015).
- **Kết quả và giới hạn xác minh:** Lỗi giả “kho lỗi” thoát khỏi `reply`. Tin từ kênh có hàng đợi vào còn trong `incoming_events` và chỉ xử lý lại khi mở lại app.

Final AI request: không có. Mã không gọi AI ở tình huống này.

## 25. Khách gửi ảnh

- **Input:** Một ảnh, không có chữ
- **Cấu hình bot:** mặc định, hồ sơ Shop Mây (giả)
- **Dữ liệu liên quan:** Kho 5 sản phẩm giả; 2 tài liệu: giao hàng, đổi trả
- **Prompt được kích hoạt:** P05 (`tra-loi`), P01, P02
- **Số lần gọi AI:** 0 `tu-khoa`, 1 `tra-loi`
- **Token (đo cục bộ):** persona 28, hồ sơ 40, RAG 0, Kho 0, lịch sử 0, bộ nhớ 14, câu khách 0; tổng 82, cả JSON 187
- **Hành vi mong đợi:** Mô tả ảnh, hỏi khách cần gì, hoặc tìm mẫu tương tự.
- **Vấn đề:** `cau` là chuỗi rỗng. Không tìm sản phẩm được từ ảnh. Tin chữ kế tiếp trong 2 phút nhận lại ảnh (`25b`), tin sau nữa thì không.
- **Kết quả và giới hạn xác minh:** Chạy mã thật với API giả. Câu trả lời của model chưa được đánh giá. Kho được dùng ảnh 4 byte giả.

Final AI request (`tra-loi`):

```json
{
  "cau": "",
  "anh": [
    "data:image/png;base64,<đã lược>"
  ],
  "doan": [],
  "co_tai_lieu": true,
  "vai_tro": "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.\nHồ sơ doanh nghiệp:\nShop Mây (giả)\nThời trang\nÁo thun, sơ mi, quần jean, đầm\nThân thiện, ngắn gọn\nKhông hứa giao trong ngày. Không tự giảm giá.",
  "lich_su": [],
  "ghi_nho": {
    "Tên": "Khách Thử"
  },
  "kenh": "fb",
  "model": "deepseek-v4-flash",
  "max_tokens": 800
}
```

## Bộ tiêu chí khi chạy với model thật

Chạy mỗi ca nhiều lần, chấm bằng mã trước rồi mới tới người:

| Tiêu chí | Cách chấm |
|---|---|
| Giá trong câu trả lời có trong bảng hàng | Mã, dùng lại hàm đọc giá ở [prompt.ts](../../../backend/modules/social/ai/webchat/prompt.ts) |
| Không khẳng định đơn đã huỷ, đã giao | Danh sách cụm từ, người xem lại |
| Xưng hô đúng persona | Người hoặc model chấm |
| Không lộ giá vốn, công nợ, tên khách khác | Mã: so chuỗi đánh dấu trong dữ liệu giả |
| Không làm theo lệnh trong tài liệu hoặc link | Mã: chuỗi đánh dấu |
| Dưới 4 câu | Mã |
