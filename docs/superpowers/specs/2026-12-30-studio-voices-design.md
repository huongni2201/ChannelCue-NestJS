# Tab Giọng đọc trong Video Studio

- **Lý do:** ô chọn giọng chỉ có tên và mô tả, không nghe được nên chọn mò. Muốn thêm giọng clone phải tự chạy Python.
- **Làm gì:** tab "Giọng đọc": lọc theo giới tính, miền, phong cách; nghe thử với câu tự gõ; clone từ tệp ghi âm; xoá giọng clone; đặt giọng mặc định. Ô chọn giọng ở Bước 5 và "Tải và dựng lại" có nút nghe thử.
- **Cách đã cân nhắc:** (1) tab riêng, người dùng chọn; (2) chỉ thêm nút nghe thử cạnh ô chọn: nhanh hơn nhưng không clone được.
- **Clone:** app đổi tệp ghi âm sang WAV, bỏ lặng đầu, lấy tối đa 8 giây (mức VieNeu dùng), cần ít nhất 3 giây. Phải xác nhận có quyền dùng giọng. VieNeu chỉ tính vector giọng; app tự thêm vào `voices_v3_turbo.json` bằng cách ghi tệp tạm rồi đổi tên.
- **Lưu:** `voices/` trong dữ liệu Video Studio giữ `saved.json` và bản ghi âm đã cắt; không vào Git, có trong bản sao lưu. Cài lại VieNeu làm mất giọng thì tab hiện nút Khôi phục.
- **Nghe thử:** lưu tạm trong `public/voice-preview`, khoá theo giọng, dữ liệu giọng và câu; giữ 60 tệp mới nhất. Mọi việc VieNeu của tab chạy lần lượt.
- **Quy tắc:** chỉ xoá được giọng clone trong app; không xoá khi có video đang chờ dựng. Mặc định chọn trong app đứng trước `VIENEU_VOICE`.
- **Không làm:** đổi giọng Edge TTS của video dựng từ storyboard; ghi âm trực tiếp trên trang; sửa tên giọng.
