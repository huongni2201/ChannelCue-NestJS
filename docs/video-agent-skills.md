# Tạo và dựng video bằng Google Antigravity và Claude Code

Khảo sát cho ChannelCue trên Windows. Các đề xuất dựa trên mã nguồn và tài liệu của tác giả. Chưa cài bộ skill mới, chạy dịch vụ tạo video hay so sánh chất lượng bản dựng thực tế.

## Chọn theo loại video

| Muốn làm gì | Bắt đầu với | Sản phẩm cần xem trước |
| --- | --- | --- |
| Quảng cáo sản phẩm từ ảnh hoặc kịch bản | [Universal Video Skills](https://github.com/svenkatreddy/universal-video-skills) và [Remotion](https://github.com/remotion-dev/skills) | Bảng phân cảnh có thời lượng và một khung hình mẫu mỗi cảnh |
| Demo ứng dụng, giới thiệu tính năng | [Video Shotcraft](https://github.com/Vincentwei1021/video-shotcraft) và Remotion | Đoạn 5–8 giây quay một thao tác thật, đọc được trên điện thoại |
| Phỏng vấn, podcast, video người nói trước máy quay | [MakeMyClip](https://github.com/MakeMyClip/editor) | Danh sách điểm cắt, bản dựng thô và phụ đề rời |
| Cắt khoảng lặng cho nhiều bản ghi | [Auto-Editor](https://github.com/WyattBlue/auto-editor) | Timeline nhập được vào phần mềm dựng đang dùng |

## Tạo video mới

1. **Chốt nội dung trước khi tạo cảnh.** Dùng [story-and-shots](https://raw.githubusercontent.com/svenkatreddy/universal-video-skills/main/skills/story-and-shots/SKILL.md) để biến thông điệp thành danh sách cảnh. Dùng [cinematic-direction](https://raw.githubusercontent.com/svenkatreddy/universal-video-skills/main/skills/cinematic-direction/SKILL.md) để chọn cỡ cảnh, nguồn sáng và chuyển động máy. Nếu cùng sản phẩm xuất hiện nhiều lần, thêm [character-consistency](https://raw.githubusercontent.com/svenkatreddy/universal-video-skills/main/skills/character-consistency/SKILL.md) và ghi rõ chi tiết phải giữ nguyên như nhãn, màu, hình dáng. Đây là hướng dẫn cho agent. Muốn sinh cảnh mới vẫn cần công cụ tạo ảnh hoặc video.
2. **Dựng bằng công cụ sẵn có.** [Skill chính thức remotion-best-practices](https://github.com/remotion-dev/skills/blob/main/skills/remotion-best-practices/SKILL.md) hướng agent tới tài liệu dựng cảnh, xử lý media và tạo thành phần có thể chỉnh sửa. Với ChannelCue, giữ phiên bản đã khóa trong [package.json](../package.json), kiểm tra khả năng tương thích trước khi dùng ví dụ mới.
3. **Chọn cách thể hiện theo chất liệu.** [Video Shotcraft](https://github.com/Vincentwei1021/video-shotcraft) có thư viện mẫu chuyển động, ví dụ Remotion và quy trình chụp giao diện thật. Chỉ chọn vài kiểu chuyển động phù hợp với thao tác. Tác giả đã thử xuất JianYing trên macOS, chưa có cơ sở để hứa xuất dự án CapCut Windows. [sub-level/marketing-videos](https://github.com/sub-level/marketing-videos) phù hợp để học qua hai phim mẫu và cách bố trí lại khung ngang, dọc từ cùng một bộ cảnh. Nên mở mẫu trong thư mục riêng.

### Khi cần thêm công cụ

| Repo | Lúc đáng dùng | Điều cần cân nhắc |
| --- | --- | --- |
| [Google Cloud GenMedia](https://github.com/GoogleCloudPlatform/genmedia-creative-studio/blob/main/experiments/mcp-genmedia/skills/README.md) | Muốn dùng Antigravity để điều phối storyboard, giọng đọc và hậu kỳ qua các skill `genmedia-producer`, `genmedia-voice-director`, `genmedia-video-editor` | Cần cấu hình [máy chủ MCP và dịch vụ Google Cloud](https://github.com/GoogleCloudPlatform/genmedia-creative-studio/blob/main/experiments/mcp-genmedia/README.md) tương ứng. Cài skill riêng chưa cấp quyền gọi Veo. |
| [fal-ai-community/skills](https://github.com/fal-ai-community/skills) | Cần sinh cảnh bổ trợ từ ảnh hoặc làm quảng cáo nhiều cảnh. Xem `product-ad-campaign` và [storyboard-to-short-film](https://github.com/fal-ai-community/skills/blob/main/skills/storyboard-to-short-film/SKILL.md). | Xem [giá theo model](https://fal.ai/pricing), duyệt ảnh tĩnh và giới hạn số lần sinh lại trước khi gửi dữ liệu. |
| [HeyGen HyperFrames](https://github.com/heygen-com/hyperframes) | Muốn thử bố cục chữ, đồ họa và video bằng HTML. Bắt đầu với skill `hyperframes`. | Thử ở dự án riêng vì đây là một trình dựng khác. Chỉ đưa vào ChannelCue nếu có lợi ích đo được so với Remotion. |

## Cài có chọn lọc cho cả hai agent

Chạy trong thư mục dự án thử nghiệm. Nhóm đầu liệt kê skill để đối chiếu tên. Nhóm sau cài vào dự án cho cả hai agent. Dòng cuối chỉ cần cho demo giao diện. Kiểm tra nội dung `SKILL.md`, script và các quyền truy cập trước khi cài. [Cú pháp của Vercel Skills](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) và [tên agent](https://github.com/vercel-labs/skills/blob/main/docs/agents.md).

```powershell
npx skills add remotion-dev/skills --list
npx skills add svenkatreddy/universal-video-skills --list
npx skills add Vincentwei1021/video-shotcraft --list

npx skills add remotion-dev/skills -s remotion-best-practices -a antigravity -a claude-code --copy
npx skills add svenkatreddy/universal-video-skills -s story-and-shots -s cinematic-direction -a antigravity -a claude-code --copy
npx skills add Vincentwei1021/video-shotcraft -s video-shotcraft -a antigravity -a claude-code --copy
```

Với `--copy`, hai nơi nhận bản sao riêng. Kiểm tra `.agents/skills/<tên>/SKILL.md` cho [Antigravity](https://antigravity.google/docs/skills/) và `.claude/skills/<tên>/SKILL.md` cho [Claude Code](https://code.claude.com/docs/en/skills). Mở dự án trong từng agent và yêu cầu đọc skill theo tên, trả về đường dẫn cùng kế hoạch dựng mà chưa chạy lệnh. Với repo Remotion hiện hữu, xem thêm [hướng dẫn cài skill](https://www.remotion.dev/docs/agents/skills).

## Dựng lại footage có sẵn

**Ưu tiên [MakeMyClip/editor](https://github.com/MakeMyClip/editor)** cho phỏng vấn, video hướng dẫn hoặc podcast. [Skill `editor`](https://github.com/MakeMyClip/editor/blob/main/skills/editor/SKILL.md) dùng Node.js 24 trở lên và FFmpeg để dựng cục bộ. Cắt theo lời thoại, tìm câu nói lại và tạo phụ đề cần cài thêm whisper.cpp và trỏ `MAKEMYCLIP_WHISPER_MODEL` tới tệp mô hình. Chạy [kiểm tra môi trường](https://github.com/MakeMyClip/editor#install-in-30-seconds) bằng `npx -y @makemyclip/editor doctor` sau khi xem xét gói.

| Môi trường | Cách cài theo [hướng dẫn của tác giả](https://github.com/MakeMyClip/editor#install-in-30-seconds) |
| --- | --- |
| Claude Code | Chạy `npx skills add MakeMyClip/editor` trong terminal rồi chọn Claude Code. |
| Google Antigravity | Chạy `agy plugin install https://github.com/MakeMyClip/editor`, sau đó kiểm tra `agy plugin list` có skill `editor`. |

**Thứ tự dựng để giữ bản có thể sửa**

1. Dùng bản sao của đoạn 30–60 giây. Yêu cầu agent liệt kê khoảng lặng và câu nói lại bằng `--dry-run`. Giữ khoảng ngắt có chủ ý, nghe lại các mối nối mà `timeline check` cảnh báo. [Hướng dẫn dựng trên timeline](https://github.com/MakeMyClip/editor/blob/main/skills/editor/references/timeline.md)
2. Nếu còn chỉnh màu, âm thanh hoặc bố cục trong Premiere Pro hay DaVinci Resolve, xuất XML và phụ đề SRT **trước khi đổi khung hình**. Với MakeMyClip, sau khi dùng `reframe` để chuyển sang 9:16 chỉ còn xuất được MP4. Kiểm tra lại vị trí khuôn mặt và chữ trên khung dọc. Cân âm lượng từng người nói trước khi chuẩn hóa âm lượng toàn video. [Giới hạn xuất và xử lý âm lượng](https://github.com/MakeMyClip/editor/blob/main/skills/editor/references/delivery.md)
3. Với tiếng Việt, thử mô hình đa ngôn ngữ và soát dấu, tên riêng, số tiền. Nếu nhận dạng chưa đạt, có thể chép lời riêng từ bản dựng đã chốt bằng [faster-whisper](https://github.com/SYSTRAN/faster-whisper#word-level-timestamps) với `language="vi"`, `word_timestamps=True`. Đây là bước Python độc lập. [Mã ngôn ngữ của Whisper](https://github.com/openai/whisper/blob/main/whisper/tokenizer.py)

**Chỉ cần cắt khoảng lặng hàng loạt rồi dựng tay?** [Auto-Editor](https://github.com/WyattBlue/auto-editor) có sẵn [skill `auto-editor-export`](https://github.com/WyattBlue/auto-editor/blob/master/skills/auto-editor-export/SKILL.md). Sau khi cài CLI, dùng `auto-editor interview.mp4 --export resolve` để tạo FCPXML hoặc `--export premiere` để tạo XML cho Premiere. Với bản thu có nhạc nền liên tục, nên nghe thử vài điểm cắt trước khi áp dụng cho cả thư mục.

## Thử trên ChannelCue

[Trình dựng storyboard](../backend/modules/video-studio/render-storyboard.mts) ghi cấu hình từng lượt vào `props.json`, dựng bằng Remotion rồi xử lý âm thanh bằng FFmpeg khi cần. [Root.tsx](../backend/modules/video-studio/src/Root.tsx) đặt bản dọc ở 720 × 1280, 30 fps. [Reup.tsx](../backend/modules/video-studio/src/Reup.tsx) chia lời thành cụm 2–3 từ, ước lượng thời điểm nhấn chữ dựa trên độ dài từ và dấu câu. Cài skill vào agent không tự thay đổi luồng chạy của [Video Studio](architecture.md).

**Thử nghiệm ưu tiên.** Dùng một đoạn tiếng Việt 30 giây có tên riêng, số tiền, khoảng nghỉ và một câu nói nhanh. Giữ nguyên hình và âm thanh. So sánh bản hiện tại với bản dùng mốc từng từ lấy từ giọng đọc sau khi cắt. Đánh dấu 10 từ ở đầu, giữa và cuối clip. Với từng từ, đếm số khung hình chênh giữa khi nghe và khi chữ được nhấn. Ở 30 fps, 3 khung hình tương đương 100 ms. Dùng mức này làm mục tiêu thử nghiệm, ghi lại số từ vượt ngưỡng và kiểm tra thủ công mọi tên riêng, con số. Nếu triển khai, giữ cách tính cũ cho dự án thiếu mốc thời gian.

**Kiểm tra trước khi giao.** Xem một lượt tắt tiếng để kiểm tra thông điệp và vùng chữ trên điện thoại. Nghe một lượt không nhìn hình để bắt lỗi hụt âm tiết, nhạc lấn giọng và tiếng nền đổi đột ngột. Xem ở tốc độ thật, dừng trước và sau mỗi điểm cắt. Lưu riêng nguồn, timeline, phụ đề và MP4.

## Hai yêu cầu mẫu để dán vào agent

**Demo ChannelCue**

> Dùng story-and-shots và cinematic-direction lên 2 phương án mở đầu cho video dọc 20 giây về thao tác lên lịch bài đăng. Khán giả là chủ shop. Dùng giao diện thật với dữ liệu giả, mở bằng kết quả đã lên lịch, sau đó cho thấy thao tác tạo ra kết quả. Trả bảng gồm thời gian, hình, lời đọc, chữ trên màn hình và lý do cắt. Chọn 1 cảnh để dựng thử 6 giây bằng video-shotcraft và Remotion sau khi tôi duyệt. Không đăng bài, không gửi dữ liệu lên dịch vụ ngoài.

**Cắt phỏng vấn tiếng Việt**

> Dùng editor trên bản sao clip để đề xuất hai đoạn 30–45 giây, mỗi đoạn có một ý trọn vẹn. Trả timecode nguồn, nguyên văn câu mở và câu kết, danh sách phần bỏ cùng lý do. Giữ các từ phủ định, điều kiện và khoảng nghỉ tạo cảm xúc. Đánh dấu từ nghe không rõ. Sau khi duyệt, xuất bản dựng có thể sửa và SRT trước, rồi làm bản MP4 dọc. Không ghi đè bản gốc hoặc tải footage lên mạng.
