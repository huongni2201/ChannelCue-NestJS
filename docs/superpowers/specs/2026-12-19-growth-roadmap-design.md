# Lộ trình tăng trưởng: Affiliate · Xây kênh · Quản lý Page

Ngày: 2026-12-19 · Trạng thái: chờ duyệt

## Ý định

Thêm các tính năng giúp ra traffic và tiền nhanh từ Affiliate, sản xuất video hàng loạt và vận hành nhiều Page, dựng trên những gì ChannelCue đã có. Không viết lại hạ tầng.

## Quyết định đã chốt

- Bình luận Facebook xử lý **bằng trình duyệt** (phiên Playwright có sẵn), không dùng Graph API. Người dùng đã chọn.
- Cách làm: **mở rộng bộ quét hộp thư có sẵn** (`backend/modules/social/social/inbox.ts`), không viết vòng lặp riêng. Đây là đề xuất của mình, người dùng chưa xác nhận rõ, nên cần xác nhận khi duyệt.
- Mọi hành động tự động đi qua hạn mức an toàn có sẵn (`accounts/guard.ts`: `checkAccount`, `recordAction`, `noteFailure`) và hàng đợi việc (`queue/task-queue.ts`).
- Luật tự động mới tạo luôn ở chế độ **chạy thử** (`dry`). Người dùng bật `live` sau khi xem ảnh chụp chạy thử.

## Những gì đã có, dùng lại

| Nhu cầu | Có sẵn |
|---|---|
| Quét bình luận, trả lời, nhắn Messenger | `social/inbox.ts`: `pollFacebook`, `replyFacebook`, `replyMessenger` |
| Trả lời dưới bình luận dưới danh nghĩa Page | `social/browser.ts`: `replyToComment(account, commentUrl, text, { actAs })` |
| Bình luận vào bài | `social/browser.ts`: `createComment` |
| Bắt SĐT, lưu lead | `social/leads.ts`: `VN_PHONE`, `normPhones`, `ingestLeads` |
| Câu xoay vòng | `infrastructure/spin.ts`: `render`, `renderVariants` |
| Gắn thẻ theo từ khóa | `chat-hub/domain/inbox.mts`: `autoTags` trong `recordMessage` |
| TTS, phụ đề karaoke, dựng Remotion | `video-studio/tts.mts`, `src/Reup.tsx` (`Subtitle`), `render-storyboard.mts` |
| Kịch bản AI, video sản phẩm từ ảnh | `video-studio/controller.mts`: `create/script`, `create/render` |
| Đọc bài của Page khác | `social/browser.ts`: `readTimelinePosts` |
| Số liệu giờ hoạt động | `analytics/store.ts`: `Summary.activity` |
| Kiểm phiên Facebook | `social/browser.ts`: `checkFacebookSession` |
| Proxy SOCKS5 theo từng tài khoản | `BrowserAccount.proxy`, `platforms/proxy.ts` (đã có test) |

## Các giai đoạn

| # | Plan | Nội dung | Phụ thuộc |
|---|---|---|---|
| 1 | `plans/2026-12-19-comment-link-automation.md` | Comment-to-DM theo từ khóa, ẩn bình luận chứa SĐT, bình luận đầu kèm link Affiliate | không |
| 2 | `plans/2026-12-19-video-affiliate.md` | URL-to-Video, kịch bản theo góc, Batch Hook, audio-first (cắt lặng, ducking, SFX), sau cùng là cắt clip từ video dài | không |
| 3 | `plans/2026-12-19-channel-ops.md` | Chuyển nội dung theo nền tảng, giờ vàng, kho bài Evergreen, theo dõi đối thủ | giờ vàng nên xong trước Evergreen |
| 4 | `plans/2026-12-19-crm-funnel.md` | Phễu nhắc khách (drip), báo cáo theo bài đăng, báo cáo bot | giai đoạn 1 (lead từ bình luận) |
| 5 | `plans/2026-12-19-account-health.md` | Theo dõi sức khỏe phiên Facebook, cảnh báo trên tab Hôm nay | không |

Giai đoạn 1, 2, 5 độc lập nhau, có thể làm song song.

## Không làm

Các mục sau trong danh sách gốc nhằm qua mặt hệ thống phát hiện của nền tảng hoặc tạo tương tác, đánh giá giả. Lộ trình này không làm chúng:

- **Anti-Reup / Video Uniquifier**: đổi MD5, tốc độ, LUT để lách bộ quét trùng lặp khi đăng lại video không phải của mình.
- **Warm-up nick tự động theo hành vi người thật**: nuôi dàn tài khoản giả.
- **Seeding chéo theo kịch bản hội thoại**: nick vệ tinh đóng vai khách thật hỏi giá, khen sản phẩm.
- **Fingerprint anti-detect, `patchright`, xoay IP trước mỗi phiên**: để nền tảng không nhận ra là tự động hóa.

Proxy SOCKS5 cho từng tài khoản đã có sẵn và giữ nguyên.

## Ngoài phạm vi (để sau)

- Ghim bình luận: giao diện Facebook hay đổi, làm sau khi bình luận đầu chạy ổn.
- Auto-reframe theo khuôn mặt: bản đầu cắt giữa khung 9:16.
- Gậy bản quyền, hạn chế quảng cáo trong theo dõi sức khỏe: cần đọc thêm trang Chất lượng Page, để sau.
- Bình luận TikTok: không có đường nhắn riêng ổn định.
