# Tìm video hot 3 ngày theo lĩnh vực và tải về làm mẫu

Ngày tra cứu: 2026-12-28. Trạng thái: đề xuất, chưa làm.

## Kết luận

- **Tìm video hot 3 ngày:** làm được và chắc chắn nhất với YouTube (API chính thức). Nền tảng khác thiếu API phù hợp.
- **Tải về:** kỹ thuật làm được (yt-dlp), nhưng điều khoản YouTube và TikTok cấm. Đăng lại video của người khác còn vướng bản quyền.
- **Làm video theo mẫu:** repo đã có (Video Lab). Phần thiếu là tìm video thật và đưa tệp vào.

## Repo đã có

| Phần | Làm được | Thiếu |
| --- | --- | --- |
| Tab Nghiên cứu (`backend/modules/video-studio/trend-research.mts`) | Hỏi AI trình duyệt theo từ khoá, 6 nền tảng, tính lượt xem/giờ | Khung ngày chỉ 7/30/90/365 (`service.mts`, `checkSearchQuery`). Link và lượt xem do AI trả, không kiểm chứng |
| Video Lab (`backend/modules/social/ai/lab.ts`) | Tải tệp lên → `rea-video` phân tích cảnh, nhịp → AI viết kịch bản mới → dựng video | Phải tự chọn tệp. App tìm `rea-video` ở `~/.channelcue/rea-video/.venv` |
| Theo dõi Page đối thủ (`social/competitors.ts`) | Bài Facebook vượt 3 lần trung vị | Chỉ Page đã thêm, không tìm theo lĩnh vực |

## Từng nền tảng

| Nền tảng | Tìm theo lĩnh vực, 3 ngày | Tải | Độ chắc của thông tin |
| --- | --- | --- | --- |
| YouTube (Shorts) | Được: `search.list` với `q`, `publishedAfter`, `order=viewCount`, `videoDuration`, `regionCode`, `relevanceLanguage`; lấy lượt xem bằng `videos.list`. Mặc định 100 lượt tìm/ngày | Điều khoản và chính sách API cấm | Trang chính thức (phần cấm tải của chính sách API đọc qua bản tóm tắt) |
| TikTok | Không có API cho doanh nghiệp: Research API chỉ cho nghiên cứu phi thương mại. Creative Center lọc 7 ngày, không lọc 3 ngày | yt-dlp hỗ trợ; điều khoản cấm cào | Điều khoản: trang chính thức (bản hiệu lực 14/01/2027, chưa đọc bản hiện hành). API, Creative Center: bài bên thứ ba |
| Instagram | Hashtag `recent_media` chỉ trả 24 giờ, tối đa 30 hashtag/7 ngày; muốn 3 ngày phải quét hằng ngày rồi gộp | yt-dlp hỗ trợ | Tài liệu Meta qua kết quả tìm kiếm |
| Facebook | Chưa tra API riêng | yt-dlp hỗ trợ Reels | Chưa kiểm |
| Douyin, Xiaohongshu | Chưa tra API | yt-dlp có trong danh sách | Chưa chạy thử |
| Kuaishou | Chưa tra API | yt-dlp không có trong danh sách | Chưa chạy thử |

Chưa cài yt-dlp trên máy này và chưa thử tải video nào.

## Ba hướng

### A. YouTube API + tự đưa tệp (đề xuất)

Nhập lĩnh vực → danh sách Shorts đăng trong 72 giờ, xếp theo lượt xem/giờ → mở link xem → người dùng thả tệp mình có quyền dùng vào Video Lab (đã có).

- Được: số liệu thật, hợp lệ phần tìm, ít mã mới. Cần khoá API miễn phí của người dùng.
- Mất: chỉ YouTube, không tự tải.

### B. A + nút tải bằng yt-dlp

- Được: một bấm từ danh sách sang Video Lab.
- Mất: trái điều khoản; dùng chung với YouTube API có thể bị khoá khoá API. yt-dlp hay hỏng khi nền tảng đổi, phải cập nhật.

### C. Quét TikTok, Douyin bằng phiên trình duyệt đã đăng nhập

- Được: phủ nhiều nền tảng, đúng nơi video ngắn hot.
- Mất: trái điều khoản, tài khoản có thể bị khoá, giao diện đổi là hỏng. Nhiều việc nhất.

## Lưu ý khi dùng video mẫu

Học cấu trúc, câu mở và nhịp; không dùng lại hình, tiếng, nhạc, mặt người. Lời nhắc của Video Lab đã yêu cầu như vậy. Đây không phải tư vấn pháp lý.

## Nguồn

- [YouTube search.list](https://developers.google.com/youtube/v3/docs/search/list)
- [YouTube quota](https://developers.google.com/youtube/v3/determine_quota_cost)
- [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies)
- [Điều khoản YouTube](https://www.youtube.com/static?template=terms)
- [Điều khoản TikTok](https://www.tiktok.com/legal/page/row/terms-of-service/en)
- [Điều kiện TikTok Research API (bên thứ ba)](https://apidojo.io/blog/tiktok-api/research-api/)
- [TikTok Creative Center (bên thứ ba)](https://www.gomarble.ai/library/guides/tiktok-creative-center/)
- [Instagram Hashtag Recent Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-hashtag/recent-media.md)
- [yt-dlp: trang được hỗ trợ](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)
