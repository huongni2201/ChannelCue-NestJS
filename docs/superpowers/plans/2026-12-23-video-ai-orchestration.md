# ChannelCue điều phối AI tạo và chỉnh sửa video

**Kế hoạch đề xuất ngày 23/12/2026** · Mốc khảo sát `061c27c` · Triển khai một phần (xem dưới)

> **Tiến độ 23/12/2026.** Xong phần mã của **T1** và nối **Muse** (T2) sau cờ `VIDEO_ORCHESTRATION=1`; kiểm thử bằng nhà cung cấp giả.
> Chưa làm: **T0** (cần tài khoản thật; chưa ca nào M1/G/C được kiểm chứng), gợi ý prompt và kiểm tra storyboard ở T2, **T3**, **T4** (giao diện sửa/so sánh/biến thể; lưu bản cha đã có), **T5**.
>
> Chỗ làm khác đề xuất:
> - Hợp đồng nhà cung cấp chỉ có `capabilities` và `run` (kèm `onSend`/`onSent`/`signal`). Chưa kênh nào cho tra lại lượt hay dừng từ xa nên chưa có `inspect`/`cancel`; bước `downloading` nằm trong `run`.
> - Không có hạn giữ việc: DB khoá độc quyền một tiến trình; cột `owner` chặn lượt cũ ghi đè.
> - Màn hình là một tab riêng **Tạo bằng AI** thay vì thêm vào `step-source.tsx`.

## 1. Kết quả cần bàn giao

Người dùng chọn tư liệu, mô tả video, chọn nơi xử lý và xem đúng tệp AI trả về. ChannelCue quản lý yêu cầu, phiên làm việc, kết quả và lịch sử chỉnh sửa. Nhà cung cấp thực hiện toàn bộ thao tác tạo hoặc thay đổi hình và tiếng.

| Hành trình | Đầu vào | Đích xử lý | Điều kiện hoàn thành |
|---|---|---|---|
| A. Ảnh thành video | Prompt và ít nhất một ảnh gốc | Muse | Nhận đúng clip mới, tải được, giữ nguyên hình và tiếng |
| B1. Tạo video | Prompt và tư liệu được hỗ trợ | ChatGPT hoặc Claude do người dùng chọn | Nhận tệp video thật từ chính lượt yêu cầu |
| B2. Chỉnh sửa | Video tải lên hoặc phiên bản đã lưu, chỉ dẫn sửa và tư liệu bổ sung | ChatGPT hoặc Claude do người dùng chọn | Có bản mới liên kết với bản gốc, so sánh và quay lại được |
| A → B2 | Chọn bản Muse rồi bấm **Chỉnh sửa bằng AI** | Chọn đích và xem danh sách tệp sắp chia sẻ | Tạo phiên bản mới sau khi người dùng gửi, giữ nguyên bản Muse |

**Giới hạn đã chốt.** Luồng mới không tự dựng, nối, cắt, lồng tiếng, gắn phụ đề, chuyển mã hay tạo lại video trên máy. Các yêu cầu này là chỉ dẫn gửi AI. Đọc thông số, kiểm tra tệp, phát thử và sao chép nguyên tệp thuộc phần quản lý. Nếu AI trả nhiều clip rời thì hiển thị từng clip. Chỉ công nhận bản hoàn chỉnh khi nhận đúng tệp hoàn chỉnh.

**Đề xuất phạm vi.** Phát hành A trước, đồng thời kiểm chứng B1 và B2 từ ngày đầu. Giữ thư viện cũ và dữ liệu dự án. Việc đăng lên Page dừng ở tạo nháp. Chưa xóa phụ thuộc dùng chung hoặc tự chuyển dữ liệu sang tài khoản khác.

## 2. Các quyết định phải kiểm chứng đầu tiên

Đây là các khả năng cần **đo riêng trên từng tài khoản và phương thức kết nối**. Tài liệu [Muse](https://muse.ai/) giới thiệu trợ lý. [OpenAI](https://help.openai.com/en/articles/8400551-chatgpt-image-inputs-faq) mô tả khả năng nhận video phụ thuộc cách tải và tài khoản. [Claude](https://support.claude.com/en/articles/8241126-upload-files-to-claude) mô tả tài liệu và ảnh. Các trang đó chưa đủ để cam kết cả ba dịch vụ đều trả video đã dựng.

- [ ] **T0.1** Xác định kênh tích hợp được hỗ trợ cho từng thao tác, quyền sử dụng, kiểu tệp, giới hạn, độ dài, chi phí và cách nhận kết quả. Ưu tiên giao diện tích hợp được nhà cung cấp cho phép. Không đưa thông tin đăng nhập, cookie hay URL có chữ ký vào báo cáo.
- [ ] **T0.2** Với tài khoản thử và tư liệu được phép dùng, chạy từng ô dưới đây. Thử thủ công trước, sau đó thử lại qua bộ kết nối. Dùng cùng mẫu ảnh sản phẩm, video mẫu có tiếng và một dấu hiệu riêng để nhận ra kết quả cũ. Không dùng tài liệu khách thật, không gọi dịch vụ tính phí trong test mặc định.
- [ ] **T0.3** Lưu biên bản tại `docs/superpowers/verification/video-providers.md` khi có kết quả. Mỗi dòng ghi mã ca, ngày, kênh, cấu hình đã ẩn danh, đầu vào, kết quả, bằng chứng đã làm sạch, giới hạn và trạng thái. Mặc định mọi ô là `unknown`.

| Ca | Thử nghiệm | Đạt khi |
|---|---|---|
| M1 | Muse nhận prompt và ảnh | Ảnh đã đính kèm trước khi gửi, tải được clip mới liên quan ảnh |
| G1 / C1 | ChatGPT / Claude tạo từ mô tả và ảnh | Từng nhà cung cấp trả video có thể tải và phát, không chỉ mô tả hoặc mã |
| G2 / C2 | ChatGPT / Claude sửa bản gốc có tiếng | Yêu cầu đổi tiêu đề ở 2 giây đầu, giữ đoạn cuối và tiếng. Xem, nghe và ghi kết quả từng điều kiện |
| G3 / C3 | Sửa lần hai, sau khi khởi động lại | Dùng đúng phiên bản và tài khoản, không lấy kết quả của lần đầu |
| R1 | Mất kết nối sau gửi, đăng nhập hết hạn, hết hạn mức | Biết khi nào cần người xử lý, không phát sinh lượt gửi thứ hai |
| R2 | Trả văn bản, mã, ảnh xem trước hoặc liên kết hết hạn | Không báo thành công, không chạy mã AI trả về |

**Quyết định sau T0.** Chỉ mở nút gửi cho tổ hợp nhà cung cấp, tài khoản, thao tác và loại đầu vào đã xác nhận. Nếu chỉ hỗ trợ soạn prompt thì cho dùng chức năng đó với nhãn riêng. Nếu chỉ thao tác thủ công được thì cho xuất gói chỉ dẫn và nhập lại tệp, ghi nguồn “Nhập thủ công”. Ghi B1/B2 còn thiếu nếu chưa tự thu được video. Nếu Muse cũng chưa đạt M1, tiếp tục làm và kiểm thử bằng bộ giả, chưa công bố luồng tự động. Không âm thầm đổi nhà cung cấp hay chạy dựng cục bộ.

## 3. Trải nghiệm và tiêu chí sản phẩm

### Tạo mới

1. Vào **Tạo video** từ menu, kết quả nghiên cứu hoặc một sản phẩm. Màn hình đầu có **Tạo từ ảnh với Muse** và **Tạo bằng ChatGPT / Claude**. Hiển thị lý do nếu chưa khả dụng.
2. Chọn ảnh và thứ tự, chọn tỉ lệ, thời lượng, tiếng, ngôn ngữ, mục tiêu và nhập prompt. Cho gửi thẳng ảnh gốc. Nút **Gợi ý prompt** tùy chọn, hiển thị đích gửi trước khi gọi. Không bắt buộc viết kịch bản hoặc tạo bảng storyboard.
3. Xem prompt cuối, tư liệu, tài khoản, giới hạn đã biết và các thông số AI chỉ có thể cố gắng đáp ứng. **Gửi tạo video** tạo một việc, mở ngay thẻ tiến trình. Đóng tab vẫn xem lại được.
4. Xem kết quả cạnh yêu cầu gốc. Có **Tải bản gốc**, **Yêu cầu sửa**, **Tạo biến thể**, **Chọn bản dùng**. Chọn bản dùng không tự đăng bài.

### Chỉnh sửa và tạo biến thể

1. Chọn video từ máy hoặc thư viện. Xem tên bản nguồn, thời lượng, hình, tiếng, tài khoản sẽ nhận tệp. Cho nhập mốc thời gian, phần cần thay đổi, phần phải giữ và yêu cầu đầu ra.
2. Ví dụ chỉ dẫn đề xuất cho B2 — “Thay câu mở từ 0 đến 3 giây bằng câu đã nhập. Giữ hình sản phẩm, tiếng và nội dung từ giây thứ 3 đến cuối. Trả một video hoàn chỉnh có thể tải xuống.” Hiển thị lời yêu cầu cho người dùng sửa trước khi gửi.
3. Mỗi lần sửa tạo bản con của đúng bản đã chọn. Có thể gửi lại tệp gốc trong phiên mới. Chỉ tiếp tục hội thoại cũ nếu đã xác nhận đúng tài khoản, đúng phiên và dịch vụ hỗ trợ. Không đòi hỏi người dùng tải xuống rồi tải lên giữa A và B2.
4. Hiện hai bản cạnh nhau, cho xem lại, nghe, chấp nhận hoặc yêu cầu sửa tiếp. Nếu cần ba cách mở đầu, tạo ba yêu cầu độc lập sau khi hiển thị số lượt. Mỗi yêu cầu chứa đủ thân bài và CTA. Chỉ chạy lại bản lỗi.

### Hàng đợi và thư viện

Dùng các tab nội bộ trong [studio-page.tsx](../../../frontend/src/features/video-studio/studio-page.tsx). Giữ Nghiên cứu, Tạo video và Thư viện. Thêm Chỉnh sửa và Đang xử lý. Giữ tương thích khóa `edit` hiện đang mở thư viện. Mỗi thẻ hiển thị dự án, bản nguồn, đích AI, thời gian chờ, trạng thái và hành động hợp lệ. Không giả lập phần trăm. Giữ nội dung nhập khi lỗi, ngăn gửi hai lần và bỏ qua phản hồi cũ khi đổi dự án.

## 4. Thiết kế kỹ thuật đề xuất

### Ranh giới module

- **Video Studio** sở hữu dự án, yêu cầu, trạng thái, bản kết quả, quyền duyệt và thư viện. Bổ sung controller trước `VideoNotFoundController` trong [video-studio.module.mts](../../../backend/modules/video-studio/video-studio.module.mts). Dùng `AppLifecycle` để khởi động và dừng bộ xử lý.
- **Social** sở hữu phiên đăng nhập và trình điều khiển từng nhà cung cấp. [app.module.ts](../../../backend/app.module.ts) cấp giao diện điều phối qua `WebChatBridge`. Không import thẳng trình điều khiển vào Video Studio. Giữ nguyên các hàm cũ phục vụ nghiên cứu, viết và tạo ảnh.
- **Dashboard** gọi HTTP qua [api.ts](../../../frontend/src/features/video-studio/api.ts). Dùng kiểu thuần ở `shared/video-jobs.ts` nếu cần dùng chung. Đầu vào bên ngoài nhận dạng `unknown`, kiểm tra ở biên. Mọi đường dẫn mới có cùng điều kiện truy cập cục bộ và dạng lỗi `{ loi, code }` của module.
- **Tệp** dùng thư mục do [service.mts](../../../backend/modules/video-studio/service.mts) quản lý theo `VIDEO_STUDIO_DATA`. Tái sử dụng vùng `products` và `output` đang được [backup.ts](../../../backend/backup.ts) sao lưu. Tránh đặt tệp tạm vào dữ liệu phát hành.

### Hợp đồng nhà cung cấp

| Thao tác đề xuất | Trách nhiệm |
|---|---|
| `capabilities(accountId)` | Trả từng khả năng tạo, sửa, nhập ảnh/video, tải kết quả, tiếp tục phiên và dừng từ xa. Phân biệt chưa kiểm, sẵn sàng, chưa đăng nhập, tạm hết hạn mức và không hỗ trợ |
| `submit(request, signal)` | Chốt đúng tài khoản, tải đủ tệp, gửi đúng một lần, trả tham chiếu lượt gửi nếu có. Ghi rõ lỗi xảy ra trước hay sau khi có thể đã gửi |
| `inspect(receipt, signal)` | Đọc tiến độ và kết quả của đúng lượt nếu dịch vụ hỗ trợ. Với giao diện chỉ theo dõi trực tiếp được, duy trì phiên đến khi nhận xong hoặc dừng chờ |
| `download(result, signal)` | Lấy đúng tệp mới trong ngữ cảnh được phép, giới hạn dung lượng, loại MIME và thời gian chờ. Không tải URL tùy ý do AI viết trong văn bản |
| `cancel(receipt)` | Trả đã dừng từ xa, chỉ dừng theo dõi, hoặc chưa xác định. UI diễn đạt đúng kết quả |

[run.ts](../../../backend/modules/social/ai/webchat/run.ts) đang mở chat mới và đóng phiên khi kết thúc. [pool.ts](../../../backend/modules/social/ai/webchat/pool.ts) chọn tài khoản rảnh. Với việc video, bổ sung đường giữ đúng tài khoản cho cả lượt. Nếu mất phiên và không thể tra lại an toàn, chuyển sang cần đối chiếu. Không áp dụng mặc định chuyển từ mục video sang media hoặc research cho tác vụ đã chọn đích.

### Lưu trữ và chống gửi trùng

Migration dự kiến `backend/migrations/007-video-ai-jobs.sql`, kiểm tra số thứ tự trước khi viết. Đề xuất bốn bảng sau.

| Bảng | Dữ liệu và ràng buộc chính |
|---|---|
| `video_projects` | ID dự án, chủ đề, mô tả, bản đang chọn, số phiên bản bản nháp, thời điểm cập nhật |
| `video_assets` | ID dự án và tư liệu, tên lưu nội bộ, tên hiển thị, loại, kích thước, thông số hình và tiếng, nguồn tải lên hoặc kết quả, ID bản cha và việc tạo ra nó |
| `video_jobs` | ID, dự án, khóa yêu cầu, dấu vân tay dữ liệu, thao tác, nhà cung cấp, tài khoản, bản nguồn, snapshot prompt và danh sách tài sản theo thứ tự, trạng thái, mã lỗi, chủ lượt, hạn giữ việc và thời điểm. Duy nhất theo dự án và khóa yêu cầu |
| `video_job_attempts` | Việc, số lượt, thời điểm chuẩn bị gửi, xác nhận, tham chiếu nội bộ, kết quả dừng, lỗi đã lọc. Duy nhất theo việc và số lượt |

Ràng buộc bản cha, tư liệu và kết quả thuộc đúng dự án. Duy nhất theo việc và mã kết quả để tải lại không tạo hai bản. Phân biệt ID tư liệu với tên tệp. Nút **Chọn bản dùng** kiểm tra phiên bản bản nháp hiện hành. Kết quả về muộn chỉ thêm lịch sử, không ghi đè lựa chọn mới. Không lưu cookie, khóa hoặc liên kết tải có chữ ký trong log và bảng lịch sử.

### Máy trạng thái

```text
queued → preparing → submitting → waiting → downloading → checking → review → approved
```

- Chốt yêu cầu bất biến trước khi xếp hàng. Nhận việc có điều kiện trong SQLite, gia hạn quyền trong khi giữ việc, thực hiện gọi ngoài giao dịch. Mọi ghi kết quả kiểm tra chủ lượt và trạng thái hiện hành.
- Lỗi trước gửi có bằng chứng chưa gửi được phép thử lại tối đa hai lần với khoảng chờ tăng dần. Hết phiên hoặc hạn mức vào `blocked`, nêu lý do. Xác nhận lại tài khoản và khả năng trước khi tiếp tục.
- Ghi `submitting` trước thao tác gửi. Mất kết nối hoặc khởi động lại ở bước này mà thiếu xác nhận thì vào `needs_check`. Nếu có tham chiếu, chỉ tra lại. Người dùng có thể nhận tệp, đánh dấu bỏ hoặc xác nhận gửi mới sau cảnh báo nguy cơ tính lượt hai lần.
- Nếu nhà cung cấp đã xong nhưng lưu lỗi, chỉ thử tải hoặc ghi lại. Ghi tệp tạm theo lượt, kiểm tra rồi đổi tên. Nếu app dừng sau đổi tên nhưng trước commit, đối chiếu tệp với việc trước khi tải lại.
- Hủy khi đang chờ thành `cancelled`. Khi đang chạy, ghi yêu cầu hủy trước, dừng thao tác cục bộ, thử hủy từ xa nếu được hỗ trợ. Callback muộn không đổi trạng thái hủy. Không hứa hoàn lại hạn mức.
- Tệp hỏng hoặc không có luồng hình thành `failed`. Tệp phát được nhưng sai thời lượng, tỷ lệ hoặc thiếu tiếng theo yêu cầu vào `review` kèm cảnh báo. Chỉ người dùng chọn bản sau khi xem. Lưu lý do khi chấp nhận sai lệch.

### HTTP dự kiến dưới `/video-studio`

| Đường dẫn tương đối | Quy ước |
|---|---|
| `GET /providers` | Trả khả năng và nhãn tài khoản an toàn cho từng thao tác |
| `POST /projects`, `GET /projects/:id` | Tạo và mở lại dự án, tư liệu và lịch sử |
| `POST /create/assets/:projectId/:file` | Mở rộng route hiện có để trả thêm ID tư liệu. Giữ trường cũ, giới hạn theo cả ứng dụng và nhà cung cấp |
| `POST /projects/:id/requests` | Nhận yêu cầu, trả 202 cùng ID việc. Cùng khóa và cùng nội dung trả việc cũ. Khóa cũ nhưng nội dung khác trả 409 |
| `GET /requests`, `GET /requests/:id` | Lọc theo dự án, trạng thái, phân trang, xem lỗi và hành động được phép |
| `POST /requests/:id/cancel`, `POST /requests/:id/reconcile`, `POST /requests/:id/retry` | Tách dừng, đối chiếu và thử lại. Chặn thử lại nếu chưa rõ lần trước đã gửi chưa |
| `GET /projects/:id/versions`, `POST /projects/:id/versions/:assetId/select` | Xem các bản, chọn bản đã duyệt. Tải hoặc phát qua route nội bộ kiểm tra ID, hỗ trợ tua |

Ví dụ thân yêu cầu B2. Các ID dưới đây là dữ liệu minh họa.

```json
{
  "requestKey": "demo-edit-002",
  "operation": "edit",
  "provider": "chatgpt",
  "accountId": "demo-account",
  "sourceAssetId": "video-v1",
  "referenceAssetIds": ["demo-logo"],
  "prompt": "Thay tiêu đề trong 2 giây đầu. Giữ nguyên giọng và đoạn kết.",
  "output": { "aspectRatio": "9:16", "durationSec": 15, "audio": "preserve" }
}
```

Với `generate` qua Muse, bỏ `sourceAssetId` và bắt buộc ảnh. Với `edit`, bắt buộc nguồn là video. Từ chối trước khi gửi nếu thiếu tệp, trùng ID, vượt giới hạn, sai dự án hoặc tài khoản không hỗ trợ. Không cắt âm thầm danh sách tệp theo giới hạn hiện tại của [common.ts](../../../backend/modules/social/ai/webchat/common.ts).

## 5. Thứ tự triển khai và nghiệm thu

Ước lượng ban đầu cho một kỹ sư đã quen repo, đơn vị ngày công. Thời gian chờ quyền truy cập, nhà cung cấp thay đổi giao diện và thử nghiệm có chi phí chưa tính vào ước lượng. Điều chỉnh sau T0. Mỗi mục bắt đầu bằng ca kiểm thử thất bại hoặc kịch bản tái hiện, kết thúc bằng kiểm tra lại cả nhánh thành công và lỗi.

| Mốc | Phụ thuộc | Ngày công | Bản bàn giao |
|---|---|---:|---|
| T0. Kiểm chứng ở mục 2 | Có tài khoản thử cho phần kiểm chứng thật | 1–2 | Ma trận khả năng và quyết định mở từng luồng |
| T1. Hợp đồng, dự án, hàng đợi | Có thể bắt đầu cùng T0 | 3–4 | Một việc giả đi hết vòng đời và khôi phục được |
| T2. Muse và thư viện tối thiểu | T1, M1 để phát hành thật | 3–5 | Từ ảnh đến clip Muse tải được |
| T3. ChatGPT và Claude | T1, các ô G/C tương ứng | 4–7 | Hai bộ kết nối triển khai từng cái độc lập, có kiểm tra đầu vào và đầu ra |
| T4. Chỉnh sửa, phiên bản và biến thể | T2, ít nhất một đích sửa đã đạt T3 để nghiệm thu thật | 3–4 | Luồng A → B2, nhiều phiên bản và khôi phục |
| T5. Chuyển luồng cũ, kiểm thử và phát hành | T2–T4 theo khả năng đã xác nhận | 2–3 | Bản phát hành giới hạn theo nhà cung cấp, có phương án quay lui |
| **Tổng dự kiến** | T0–T2 khoảng **7–11 ngày** | **16–25** | Chỉ cam kết các ô đã kiểm chứng |

### T1. Hạ tầng và lát cắt đầu tiên

- [ ] Tạo `backend/modules/video-studio/orchestration/` với `contracts.mts`, `repository.mts`, `worker.mts`, `results.mts`. Dùng SQLite hiện có, kiểm tra migration trên DB trống và DB có video cũ. Tận dụng logic hàng đợi phù hợp, không lấy hàng đợi render trong bộ nhớ làm nguồn trạng thái.
- [ ] Đăng ký `controllers/requests.controller.mts` và giao diện nhà cung cấp giả qua điểm ghép module. Kết nối [assets.controller.mts](../../../backend/modules/video-studio/controllers/assets.controller.mts), [core.controller.mts](../../../backend/modules/video-studio/controllers/core.controller.mts) và [gateway.mts](../../../backend/modules/video-studio/gateway.mts). Dọn tệp chưa hoàn tất khi ngắt tải.
- [ ] Làm mẫu frontend qua `api.ts`, `use-job.ts`, `studio-page.tsx`. Gửi một ảnh mẫu đến bộ giả và lấy video có sẵn trong fixture. Kiểm thử hai việc cùng tài khoản, hai tài khoản độc lập, tắt app khi chờ.
- [ ] **Đạt** khi nhấn gửi hai lần chỉ gọi bộ giả một lần, tải lại trang vẫn thấy việc, dừng rồi mở lại không gửi trùng, không có tiến trình dựng cục bộ.

### T2. Muse từ ảnh gốc đến thư viện

- [ ] Mở rộng [types.ts](../../../backend/modules/social/ai/webchat/types.ts), [run.ts](../../../backend/modules/social/ai/webchat/run.ts), [pool.ts](../../../backend/modules/social/ai/webchat/pool.ts), [muse.ts](../../../backend/modules/social/ai/webchat/muse.ts) và [media.ts](../../../backend/modules/social/ai/webchat/media.ts). Phân biệt ảnh xem trước, tệp đã gửi, kết quả cũ và kết quả mới. Lọc thông tin nhạy cảm khỏi log, kể cả URL tải.
- [ ] Thêm lựa chọn gửi ảnh trực tiếp trong [step-source.tsx](../../../frontend/src/features/video-studio/create/step-source.tsx). Tận dụng [video-prompt.ts](../../../backend/infrastructure/video-prompt.ts) cho gợi ý về sản phẩm, góc máy, chuyển động, thông tin cần giữ. Người dùng có thể sửa hoặc dùng nguyên prompt tự nhập.
- [ ] Thay kết thúc tự động ở [use-pipeline.ts](../../../frontend/src/features/video-studio/create/use-pipeline.ts) bằng nhận kết quả. Nhánh mới không đi qua `startExport`, `create/render` hoặc `create/render-variants`. Giữ file nguyên định dạng. Cho tải xuống khi trình phát không hỗ trợ codec, không đổi đuôi giả thành MP4.
- [ ] **Đạt** khi dữ liệu tệp đã lưu trùng byte với tệp nhà cung cấp trả về, có thể phát hoặc tải sau khởi động lại, không yêu cầu storyboard. Xác nhận riêng M1 trên tài khoản thật trước khi bật.

### T3. Hai bộ kết nối độc lập

- [ ] **ChatGPT.** Tách kết quả tệp có thể tải khỏi văn bản trong [chatgpt.ts](../../../backend/modules/social/ai/webchat/chatgpt.ts). Xử lý trường hợp câu trả lời chứa tệp đính kèm thay vì thẻ video. Dùng đúng tệp của lượt này. Kiểm thử riêng G1 và G2.
- [ ] **Claude.** Tạo `backend/modules/social/ai/webchat/claude.ts` và `backend/ops/claude.json` nếu T0 xác nhận kênh trình duyệt thích hợp. Đối chiếu [settings.ts](../../../backend/modules/social/ai/webchat/settings.ts), [index.ts](../../../backend/modules/social/ai/webchat/index.ts), [accounts.ts](../../../backend/modules/social/accounts/accounts.ts), [login.ts](../../../backend/modules/social/accounts/login.ts), [executor.ts](../../../backend/modules/social/platforms/executor.ts) và [ai-settings.tsx](../../../frontend/src/features/system/ai-settings.tsx). Xác nhận đăng nhập, hết phiên và đăng xuất. Không tự nhận hỗ trợ sửa video chỉ từ việc chat được.
- [ ] Nếu kênh phù hợp là tích hợp riêng, triển khai cùng hợp đồng qua `AppModule`, không ép đi qua trình duyệt. Giữ cấu hình cũ của Gemini, Muse và ChatGPT cho tính năng khác. Không tự bật API trả phí.
- [ ] **Đạt** khi mỗi nhà cung cấp có kết quả kiểm thử riêng cho tạo và sửa, từ chối thao tác không hỗ trợ trước lúc chuyển tệp. Thử không có quyền, nhận văn bản, tệp hết hạn và hai tài khoản cùng nhà cung cấp.

### T4. Sửa nhiều vòng, biến thể và kiểm soát chất lượng

- [ ] Giữ [edit-video.tsx](../../../frontend/src/features/video-studio/edit-video.tsx) và [results.tsx](../../../frontend/src/features/video-studio/results.tsx) cho thư viện cũ. Thêm `edit-request.tsx`, `job-list.tsx`, `version-compare.tsx` trong cùng thư mục. Tách hàm dựng yêu cầu khỏi hook React.
- [ ] Lưu bản nguồn, thay đổi mong muốn và các điều kiện giữ nguyên. Hỗ trợ chọn lại bản bất kỳ. Sau khi sửa prompt, nguồn, tỉ lệ hoặc tư liệu, kết quả cũ vẫn xem được và không tự trở thành kết quả bản mới.
- [ ] Cho chọn “Thay 3 giây đầu”, “Đổi phụ đề”, “Đổi tỉ lệ” hoặc chỉ dẫn riêng nếu đích hỗ trợ. Mỗi biến thể có khóa yêu cầu riêng. Bản B lỗi không làm mất A, C. Dừng hàng loạt không tự khởi động bản tiếp theo.
- [ ] Kiểm tra kích thước, định dạng thực, luồng hình, thời lượng, tỉ lệ và có tiếng khi yêu cầu. Đề xuất cảnh báo lệch thời lượng trên mức lớn hơn giữa 1 giây và 10% mục tiêu. Người duyệt kiểm tra đúng sản phẩm, thông tin giá, chữ, giọng, đoạn kết và CTA. Không coi việc có luồng tiếng là bằng chứng đã giữ đúng giọng.
- [ ] **Đạt** khi tạo V1 bằng Muse, sửa thành V2, tiếp tục sửa V2 thành V3, chọn lại V1 mà cả ba tệp vẫn nguyên vẹn. Thử trường hợp V2 về sau khi đã chuyển sang dự án khác.

### T5. Chuyển đổi và phát hành

- [ ] Bổ sung cờ phát hành `videoOrchestration` cho giai đoạn thử. Khi bật, mọi nút tạo, chỉnh sửa, tạo biến thể và chạy tự động dùng hàng đợi mới. Chặn cả đường gọi trực tiếp tới render cũ. Tác vụ cũ đang chạy được xử lý dứt điểm trước chuyển đổi.
- [ ] Rà cả [Video Lab](../../../frontend/src/features/lab/video.tsx) và [renderRemake](../../../backend/modules/social/ai/lab.ts). Hiện Lab ghép clip bằng FFmpeg và bỏ tiếng. Giữ phân tích nếu cần, chuyển kịch bản sang Video Studio, ngăn [route render Lab](../../../backend/modules/social/http/routes/lab.ts) tạo video cục bộ trong chế độ mới. Với video dài, chỉ nhận bản hoàn chỉnh do AI trả về hoặc hiển thị rõ các phần rời.
- [ ] Bảo toàn `/results`, `/files/:name` và thư viện cũ. Chỉ nhập metadata khi cần, không di chuyển hoặc xóa tệp gốc. Tránh quét nhầm tệp tạm. Kiểm tra sao lưu, phục hồi, tên Unicode, thư mục có khoảng trắng và [đóng gói desktop](../../../desktop/stage.mjs).
- [ ] Nếu nối Planner, mở bản nháp bằng [open-composer.ts](../../../frontend/src/features/planner/open-composer.ts) sau khi kiểm tra loại tệp và giới hạn của kênh. Với video lớn, dùng tham chiếu media do backend quản lý, tránh chuyển cả video sang chuỗi base64 trong dashboard. Không tự đăng.
- [ ] Cập nhật [kiến trúc](../../architecture.md), [quy tắc Video Studio](../../../backend/modules/video-studio/AGENTS.md) và [quy tắc Social](../../../backend/modules/social/AGENTS.md) trong lần triển khai thay đổi tổ chức module. Ghi rõ nhánh nào của [kế hoạch Video Affiliate](2026-12-19-video-affiliate.md) đã được thay thế.
- [ ] **Quay lui** khi gửi sai đích, trùng lượt, sai tệp, mất bản hoặc phát sinh render cục bộ. Dừng nhận việc mới, bảo toàn việc đã gửi và tệp, đối chiếu trước khi tiếp tục. Có thể quay về giao diện đọc thư viện cũ. Không tự chuyển yêu cầu đang treo sang trình dựng cũ.

## 6. Bộ kiểm thử và điều kiện phát hành

Các tệp hậu tố “mới” dưới đây được tạo cùng phần triển khai. Khởi động từ [hướng dẫn kiểm thử](../../../test/AGENTS.md). Dùng `withTestDb`, thời gian giả điều khiển được, nhà cung cấp giả và dữ liệu tự tạo. Mỗi test có đếm số lần gửi, tải kết quả và số hàng sau khi chạy lại.

| Tệp trong `test/` | Ca bắt buộc |
|---|---|
| `video-provider-contract.test.mts` (mới), `webchat.test.mts` | Đúng đích, ảnh theo thứ tự, giới hạn đính kèm, đăng nhập lại, không trả tệp cũ, không rò thông tin trong log |
| `video-jobs.test.mts` (mới) | Đồng thời, khóa trùng, chủ cũ trả muộn, mất kết nối trước/sau gửi, hủy, tắt ứng dụng, lỗi ghi DB sau tải |
| `video-assets.test.mts` (mới) | Hai dự án có tên file trùng, sai ID, tệp quá lớn, giả đuôi MP4, thiếu tiếng, sai tỉ lệ, clip gốc và bản sửa |
| `studio-orchestration.test.mts` (mới), `review-fixes-video.test.mts` | Đổi dự án hoặc kịch bản trong lúc chờ, chọn phiên bản, khôi phục sau lỗi, ba hook giữ thân bài và CTA |
| `video-orchestration-e2e.mts` (mới) | Chrome và server dùng DB tạm, đi từ ảnh tới V1 rồi V2, tải lại, dừng, thử lại. Đếm 0 lần gọi trình dựng, kể cả Lab |
| `backup-release.test.mts` và E2E desktop | Mở thư viện cũ, sao lưu và khôi phục dự án mới không mất tệp hoặc nhân đôi việc |

**Lệnh nghiệm thu sau khi triển khai** từ gốc repo, trên bản sao cô lập nếu đã có đầu ra build cần giữ.

```powershell
npm run build
node --test test/studio-*.test.mts test/video-*.test.mts test/review-fixes-video.test.mts test/webchat.test.mts test/backup-release.test.mts
npm test
npm run test:e2e
node --test test/video-orchestration-e2e.mts
```

Với bản cài đã chuẩn bị, chạy thêm `npm run verify:release` và `npm run test:desktop:e2e`. Nếu thay extension, kiểm tra riêng theo [hướng dẫn extension](../../../frontend/extension/AGENTS.md).

**Điều kiện mở cho người dùng** — Các bài thử mô phỏng đạt, không gửi trùng, không lẫn dự án, không sửa byte kết quả, không dựng trên máy. Mỗi tổ hợp công bố hỗ trợ có biên bản thử thật đúng phiên bản kết nối. Ghi riêng số lượt thành công, trả văn bản, cần đối chiếu, lỗi tải, thời gian chờ và số lần yêu cầu sửa theo nhà cung cấp. Chỉ ghi mã việc và số liệu vận hành, không ghi nội dung tư liệu.

**Việc bắt đầu ngay** — Chạy T0 cùng lúc với T1. Bản demo đầu tiên chỉ cần một ảnh, một prompt, một bộ giả trả clip, một hàng chờ và một màn hình phát lại sau khi mở lại app. Khi M1 đạt, thay bộ giả bằng Muse và kiểm chứng cùng hành trình trước khi mở rộng.

## 7. Đạo diễn hình ảnh và kiểm chứng prompt

**Đã áp dụng vào luồng hiện có.** [Bộ tạo prompt](../../../backend/infrastructure/video-prompt.ts) hướng dẫn AI viết storyboard và tạo video theo ba trường hợp bên dưới. [Test hồi quy](../../../test/video-prompt.test.mts) kiểm tra nội dung chỉ dẫn. Việc đánh giá clip thật nằm trong T2–T4. Các mẫu chỉnh sửa dưới đây dành cho luồng B2 dự kiến.

### Cơ sở thiết kế

Chọn các repo có trên 10.000 sao và có hướng dẫn hoặc mã xử lý prompt video trực tiếp. Số sao làm tròn theo GitHub tại thời điểm tra cứu, tính cho toàn bộ repo. Hiệu quả trên từng đích được đánh giá bằng clip thử ở T4.

| Repo và tài liệu gốc | Sao GitHub | Áp dụng vào ChannelCue |
|---|---|---|
| [OpenAI Cookbook · Sora 2](https://github.com/openai/openai-cookbook/blob/main/examples/sora/sora2_prompting_guide.ipynb) | 78.600 | Chia hành động thành nhịp quan sát được. Mỗi cảnh ưu tiên một hành động và một hướng máy. Giữ hướng sáng và bảng màu qua điểm cắt. |
| [Wan-Video/Wan2.1 · prompt_extend.py](https://github.com/Wan-Video/Wan2.1/blob/main/wan/utils/prompt_extend.py) | 17.800 | Dùng động từ cụ thể, xác định quan hệ không gian và tách chuyển động máy khỏi chuyển động chủ thể. Ví dụ máy đứng yên, ngón tay ấn xuống, nắp xoay lên quanh bản lề. |
| [Lightricks/LTX-Video · prompt enhancer](https://github.com/Lightricks/LTX-Video/blob/main/ltx_video/utils/prompt_enhance_utils.py) | 11.800 | Kể hành động theo thứ tự xảy ra. Khi có ảnh, dùng ảnh làm mốc nhận diện và mô tả phần thay đổi. |

Đây là nguyên tắc dàn cảnh dùng để thử nghiệm. T0 vẫn phải kiểm chứng riêng giới hạn thời lượng, tỉ lệ, âm thanh và khả năng chỉnh sửa của từng đích. Khi đích có tùy chọn kỹ thuật riêng, truyền thông số vào đúng tùy chọn và kiểm tra lại tệp nhận được.

### Mẫu thực hành cho cùng một sản phẩm

Ví dụ dùng bình giữ nhiệt có nắp bật, ảnh thật do người dùng cung cấp. Chỉ mô tả thao tác quan sát được. Thay đặc điểm theo đúng ảnh trước khi gửi.

**A · Muse, ảnh thành video, 6 giây, 9:16**

> Bắt đầu đúng khung ảnh tham chiếu. Giữ nguyên màu thân bình, tỉ lệ và nhãn. Máy cố định, lấy nét vào chốt. Từ 0 đến 2 giây, ngón cái chạm chốt. Từ 2 đến 4 giây, ngón cái ấn xuống, nắp bật lên quanh bản lề và dừng ở vị trí mở. Hai giây cuối giữ yên để thấy miệng bình. Một tiếng tách lúc chốt nhả, không lời đọc.

**B1 · Tạo từ mô tả, 8 giây, 9:16**

> Cận cảnh ngang tầm bàn. Bình xanh rêu trên mặt gỗ sáng, ánh sáng cửa sổ từ trái, nền mờ. Máy tiến chậm về phía nắp trong 3 giây đầu rồi dừng. Một bàn tay ấn chốt, nắp mở. Giữ khung hình cuối 2 giây. Tiếng chốt đồng bộ với lúc mở. Chừa vùng trống phía trên cho tiêu đề.

**Storyboard · Ba cảnh trong 10 giây**

| Thời gian | Khung hình đầu | Chuyển động và điểm kết |
|---|---|---|
| 0–2 giây | Đặc tả chốt, tay ở bên phải | Tay tiến tới, ngón cái dừng ngay trên chốt. Máy đứng yên. |
| 2–6 giây | Cận cảnh rộng hơn, cùng hướng tay và ánh sáng | Nhấn chốt, nắp xoay quanh bản lề. Giữ nét ở miệng bình khi nắp dừng. |
| 6–10 giây | Bình đang mở trên bàn | Tay rời sang phải. Máy lùi nhẹ, dừng với toàn bộ bình trong khung. |

**B2 · Chỉnh sửa một yếu tố trên bản đã chọn**

> Dùng video V1 đính kèm. Trong 0–2 giây thay tiêu đề bằng “Mở nắp bằng một tay”, đặt phía trên, tránh che chốt. Từ giây 2 giữ nguyên hình, nhịp cắt và câu kết của V1. Giữ âm thanh gốc xuyên suốt. Trả một video hoàn chỉnh, cùng thời lượng và tỉ lệ với V1.

### Đưa vào các mốc triển khai

- [ ] **T2 · Xem trước.** Cho chọn prompt tự viết hoặc gợi ý đạo diễn. Hiện nguyên văn nội dung cuối cùng, ảnh theo thứ tự và thông số trước khi gửi. Lưu phiên bản mẫu cùng việc để có thể tái hiện.
- [ ] **T2 · Kiểm tra storyboard.** Nếu thiếu cảnh, sai tổng thời lượng hoặc mô tả chuyển động vượt 350 ký tự, đánh dấu đúng cảnh và đề nghị viết gọn. Giữ điểm dừng và lời thoại khi sửa. Chỉ dẫn giới hạn trong prompt hiện tại chưa bảo đảm AI luôn tuân thủ.
- [ ] **T3 · Chỉnh sửa.** Gắn bản nguồn, mốc bắt đầu và kết thúc, một thay đổi chính, phần cần giữ và định dạng đầu ra. Chỉ mở khi G2 hoặc C2 tương ứng đạt. Không nhận bản mô tả làm video kết quả.
- [ ] **T4 · So sánh A/B.** Dùng ba bộ tư liệu có quyền sử dụng, mỗi bộ chạy prompt cũ và mới trên cùng tài khoản, cùng cấu hình. Nếu có thể, giữ cùng seed. Xáo thứ tự xem, ghi số lần phải sửa và quyết định chọn bản. Với mẫu nhỏ chỉ báo kết quả quan sát.

### Phiếu duyệt từng cặp video

Chấm mỗi tiêu chí từ 0 đến 2, tương ứng sai, cần sửa và đạt. Ghi mốc giây của lỗi để đưa vào lượt chỉnh tiếp theo.

| Tiêu chí | Câu hỏi khi xem lại |
|---|---|
| Trung thực | Hình dáng, màu, chữ trên nhãn và thông tin sản phẩm có đúng tư liệu? |
| Mở đầu | Hai giây đầu có cho thấy ngay thao tác hoặc vấn đề chính? |
| Chuyển động | Điểm tiếp xúc, hướng chuyển động, bản lề và điểm dừng có hợp lý? |
| Liên tục | Vị trí tay, ánh sáng, hướng máy và vật thể có nối tiếp qua điểm cắt? |
| Âm thanh và kết | Tiếng, im lặng, lời đọc và đoạn kết có phù hợp yêu cầu? |

Ngưỡng thử nghiệm đề xuất là 8/10. Loại bản sai sản phẩm, bịa thông tin hoặc thay đổi phần bắt buộc giữ dù tổng điểm cao. Với B2, so trực tiếp hai bản tại đoạn sửa và ít nhất một đoạn ngoài vùng sửa. Người dùng quyết định bản cuối.

