# 01. Danh mục prompt

Phạm vi: mã ngày 25/12/2026, số dòng theo commit `18490f2`. Một “prompt” ở đây là một khối chữ có tác giả riêng và đi tới model: chỉ dẫn, vỏ bọc, nhãn dữ liệu, đuôi do adapter thêm. Hai mẫu system + user viết liền trong cùng một hàm tính là một.

| Nhóm | Số lượng |
|---|---|
| Tổng số | 68 |
| Có nội dung trong repo | 66 |
| Viết cứng trong mã | 64 |
| Nằm ở máy chủ RevidAPI, không đọc được | 2 |
| Chạy trong luồng thường | 55 |
| Chỉ chạy khi đủ điều kiện | 13 |

## Bảng đầy đủ

| ID | Tên prompt | File:line | Function | Nguồn | Role | Mục đích | Điều kiện kích hoạt | Có thể cấu hình | Runtime sử dụng |
|---|---|---|---|---|---|---|---|---|---|
| P01 | Persona mặc định | [config.mts:16](../../../backend/modules/chat-hub/config.mts#L16) | DEFAULT_CONFIG | Mặc định trong mã, ghi đè bằng cấu hình | `vai_tro` | Vai trò, xưng hô | Mỗi lượt bot trả lời | Có, UI “Cách trả lời” | Active, bị thay nếu chủ đã sửa |
| P02 | Khối “Hồ sơ doanh nghiệp” của bot | [reply-model.mts:39](../../../backend/modules/chat-hub/domain/reply-model.mts#L39) | askReplyModel | Ghép chuỗi từ hồ sơ | `vai_tro` | Thông tin cửa hàng | Có hồ sơ doanh nghiệp | Nội dung có, tiêu đề không | Active, người dùng không thấy phần ghép |
| P03 | Nhãn giá và tồn kho | [erp.mts:60](../../../backend/modules/chat-hub/domain/erp.mts#L60) | findProducts | Ghép chuỗi từ bảng hàng | `doan[0]` | Giá, tồn | Câu khách khớp sản phẩm | Không | Active |
| P04 | Khối “[Nội dung link …]” | [web-content.mts:82](../../../backend/modules/chat-hub/lib/web-content.mts#L82) | expandLinks | Ghép từ trang web ngoài | `cau` | Cho AI đọc link khách gửi | Tin có URL | Không | Có điều kiện, dùng ngoài dự kiến: nằm trong lời khách |
| P05 | Prompt máy chủ “tra-loi” | ngoài repo | RevidAPI | Máy chủ bên thứ ba | không biết | Dựng câu trả lời, chống bịa | Mỗi lượt bot trả lời | Không | Active, không xem được nội dung |
| P06 | Prompt máy chủ “tu-khoa” | ngoài repo | RevidAPI | Máy chủ bên thứ ba | không biết | Sinh từ khoá đồng nghĩa | Kho tri thức không có đoạn mạnh | Không | Active, không xem được nội dung |
| P07 | INSTRUCTIONS nhân viên AI | [ai-staff.mts:91](../../../backend/modules/chat-hub/domain/ai-staff.mts#L91) | callAi | Template literal | system | Quy tắc và JSON đầu ra | Có việc giao cho nhân viên AI | Không | Active |
| P08 | Nhiệm vụ riêng `aiNhiemVu` | [ai-staff.mts:219](../../../backend/modules/chat-hub/domain/ai-staff.mts#L219) | callAi | DB `nhanVien` | system (nối cuối) | Nhiệm vụ riêng từng AI | Bản ghi có trường này | Chỉ sửa trong DB | DB-only, không có UI |
| P09 | Dòng vai trò và 6 khối dữ liệu phòng ban | [ai-staff.mts:172](../../../backend/modules/chat-hub/domain/ai-staff.mts#L172) | runTask, CONTEXT_BUILDERS | Ghép từ ERP/CRM | user | Số liệu cho AI | Mỗi việc nhân viên AI | Không | Active, chèn lại lần hai ở lượt duyệt |
| P10 | System người duyệt | [ai-staff.mts:219](../../../backend/modules/chat-hub/domain/ai-staff.mts#L219) | callAi | Literal | system | Vai duyệt | Sau mỗi việc, trừ AI Điều hành | Không | Active |
| P11 | Yêu cầu duyệt | [ai-staff.mts:211](../../../backend/modules/chat-hub/domain/ai-staff.mts#L211) | review | Template literal | user | Đối chiếu số liệu | Còn ngân sách AI | Không | Active |
| P12 | Đề bài phân tích thị trường | [market.mts:79](../../../backend/modules/chat-hub/domain/market.mts#L79) | analysisBrief | Template literal | user (trong `moTa`) | Báo cáo thị trường | `TU_VAN_HANH=1`, đủ khoá và hồ sơ | Không | Có điều kiện |
| P13 | Đề bài chia việc | [market.mts:94](../../../backend/modules/chat-hub/domain/market.mts#L94) | runMarketResearch | Template literal | user (trong `moTa`) | Chia việc theo báo cáo | Báo cáo thị trường được duyệt | Không | Có điều kiện |
| P14 | Bốn mục tiêu vận hành | [ops-advisor.mts:27](../../../backend/modules/chat-hub/domain/ops-advisor.mts#L27) | goalsFor | Mảng literal | user (trong `moTa`) | Tự sinh việc | `TU_VAN_HANH=1` | Không | Có điều kiện |
| P15 | System lịch đăng | [post-scheduler.mts:134](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L134) | planSchedule | Template literal | system | Viết bài theo lịch | Bật `lichTuDong` hoặc gọi tay | Không | Có điều kiện, không có UI bật |
| P16 | User lịch đăng | [post-scheduler.mts:136](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L136) | planSchedule | Template literal | user | Kênh, sản phẩm, thị trường, bài cũ | Như trên | Một phần, qua API | Có điều kiện |
| P17 | TONE_GUIDE theo nền tảng | [post-scheduler.mts:12](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L12) | planSchedule | JSON trong mã | user | Độ dài, giọng từng kênh | Kênh không có `prompt` riêng | Không | Có điều kiện, bị `prompt` của kênh thay hẳn |
| P18 | Prompt riêng của kênh đăng | [post-channels.controller.mts:21](../../../backend/modules/chat-hub/http/controllers/post-channels.controller.mts#L21) | PostChannels controller | Cấu hình | user | Giọng riêng của kênh | Kênh có trường `prompt` | Chỉ qua API | API-only, không có UI |
| P19 | System trợ lý tự động | [agent.ts:19](../../../backend/modules/social/ai/agent.ts#L19) | systemPrompt | Template literal | system | Vai trò, giờ, quy tắc JSON | Chạy trợ lý | Một phần (`brief`) | Active, gửi lại ở mọi bước |
| P20 | Mô tả 28 công cụ | [agent-tools.ts](../../../backend/modules/social/ai/agent-tools.ts) | TOOLS | Object trong mã | system | Danh sách công cụ | Chạy trợ lý | Không | Active, gửi lại ở mọi bước |
| P21 | Nhắc sai định dạng | [agent.ts:55](../../../backend/modules/social/ai/agent.ts#L55) | runLoop | Literal | user | Sửa lỗi JSON | AI trả sai JSON | Không | Có điều kiện |
| P22 | Khối ngữ cảnh doanh nghiệp | [javis.ts:31](../../../backend/modules/social/ai/javis.ts#L31) | context | Ghép brief, hồ sơ, giọng, ghi nhớ | trong system | Dùng chung cho Social | Mọi luồng Social có ngữ cảnh | Nội dung có (Bộ não, Hồ sơ) | Active, chèn vào 9 luồng |
| P23 | Viết bài | [javis.ts:76](../../../backend/modules/social/ai/javis.ts#L76) | composePost | join | một khối | Soạn bài đăng | Bấm viết bài, hoặc sau nghiên cứu | Không | Active |
| P24 | Chat thử của Bộ não | [javis.ts:98](../../../backend/modules/social/ai/javis.ts#L98) | chatTest | Template literal | system | Thử giọng | Bấm Chat thử | Persona có | Active, khác luồng Kênh Chat thật |
| P25 | Nhắn lại khách cũ | [javis.ts:138](../../../backend/modules/social/ai/javis.ts#L138) | personalize | Template literal | system | Cá nhân hoá tin | Bật AI khi chạy remarketing | Mẫu tin có | Active, gửi khách không qua duyệt |
| P26 | Gợi ý trả lời hộp thư Social | [inbox.ts:425](../../../backend/modules/social/social/inbox.ts#L425) | suggestNow | join | một khối | Soạn hoặc tự gửi trả lời | Có tin mới, bật tự soạn hoặc tự chăm sóc | Persona, ghi nhớ có | Active |
| P27 | Sinh ý tưởng bài | [idea-generator.ts:45](../../../backend/modules/social/social/idea-generator.ts#L45) | buildPrompt | join | một khối | 10 ý tưởng | Chạy sinh ý tưởng | Không | Active |
| P28 | Viết bài từ ý tưởng | [page-plan.ts:63](../../../backend/modules/social/social/page-plan.ts#L63) | writePrompt | join | một khối | Lấp lịch Page | Bật kế hoạch Page | Không | Active |
| P29 | Nghiên cứu nội dung | [lab.ts:119](../../../backend/modules/social/ai/lab.ts#L119) | doResearch | join | một khối | Báo cáo chủ đề | Bấm nghiên cứu | Không | Active |
| P30 | Kịch bản làm lại video | [lab.ts:188](../../../backend/modules/social/ai/lab.ts#L188) | remakeScript | Template literal | system + user | Kịch bản từ video mẫu | Bấm làm lại | Không | Active |
| P31 | Làm lại bài đối thủ | [competitors.ts:61](../../../backend/modules/social/social/competitors.ts#L61) | remakePrompt | join | một khối | Bài mới từ bài đối thủ | Bấm làm lại | Không | Active |
| P32 | Chuyển bài theo nền tảng | [post-adapt.ts:21](../../../backend/modules/social/social/post-adapt.ts#L21) | adaptPrompt + PLATFORM_RULES | join + JSON trong mã | một khối | Bản riêng từng nền tảng | Bấm chuyển bài | Không | Active |
| P33 | Lọc khách trên bình luận | [marketing-radar.ts:11](../../../backend/modules/social/social/marketing-radar.ts#L11) | RADAR_PROMPT | Template literal | system | Chấm điểm và viết trả lời | Chạy radar | Tên sản phẩm có | Active |
| P34 | Viết lại câu trả lời khách tiềm năng | [marketing-leads.ts:34](../../../backend/modules/social/social/marketing-leads.ts#L34) | rewriteLead | Template literal | system | Đổi cách nói | Bấm viết lại | Không | Active |
| P35 | System nhắn chào hàng | [outreach-drafting.ts:126](../../../backend/modules/social/social/outreach-drafting.ts#L126) | AI_SYSTEM | join | system | Quy tắc tin chào hàng | Bật AI cho chào hàng | Không | Active |
| P36 | User nhắn chào hàng | [outreach-drafting.ts:136](../../../backend/modules/social/social/outreach-drafting.ts#L136) | aiUserPrompt | join, thay bằng `settings.aiPrompt` | user | Thông tin khách | Như trên | Có | Active, bị `aiPrompt` thay hẳn |
| P37 | Prompt bình luận chiến dịch | [comment-prompt.txt:1](../../../backend/modules/social/comment-prompt.txt#L1) | DEFAULT_AI_PROMPT | Tệp văn bản | system | Bình luận nhóm | Chiến dịch bật AI | Có, trong trình sửa chiến dịch | Active, bị `aiPrompt` thay hẳn |
| P38 | Vỏ bình luận chiến dịch | [campaigns.ts:34](../../../backend/modules/social/social/campaigns.ts#L34) | commentSystemPrompt | join | system | Thêm hồ sơ và câu gần đây | Như trên | Không | Active, người dùng không thấy phần nối |
| P39 | Viết lại bài cho nhiều nhóm | [prompt.ts:10](../../../backend/modules/social/ai/webchat/prompt.ts#L10) | buildPrompt + 5 văn phong | join + mảng | một khối | Tránh trùng bài | Đăng nhiều nhóm có bật viết lại | Không | Active, tối đa 3 lượt |
| P40 | Thử đồ mặc định | [tryon.ts:13](../../../backend/modules/social/ai/tryon.ts#L13) | DEFAULT_TRYON_PROMPT | Literal tiếng Anh | ảnh | Ghép trang phục | Chạy thử đồ | Có | Active, bị prompt riêng thay hẳn |
| P41 | Vỏ thử đồ | [tryon.ts:61](../../../backend/modules/social/ai/tryon.ts#L61) | buildTryOnPrompt | Ghép chuỗi | ảnh | Thêm tỉ lệ và ghi chú | Như trên | Không | Active |
| P42 | Tạo ảnh trong Studio | [studio.ts:33](../../../backend/modules/social/ai/studio.ts#L33) | generate | Template literal | ảnh | Bọc mô tả ảnh | Bấm tạo ảnh | Không | Active |
| P43 | Tạo ảnh của trợ lý | [agent-tools.ts:64](../../../backend/modules/social/ai/agent-tools.ts#L64) | generate_image | Template literal | ảnh | Bọc mô tả ảnh | Trợ lý gọi công cụ | Không | Active, trùng ý với Studio |
| P44 | Tạo video của trợ lý | [agent-tools.ts:77](../../../backend/modules/social/ai/agent-tools.ts#L77) | generate_video | Template literal | video | Bọc mô tả video | Trợ lý gọi công cụ | Không | Active, không dùng quy chuẩn video chung |
| P45 | Tiền tố đạo diễn | [video-prompt.ts:24](../../../backend/infrastructure/video-prompt.ts#L24) | withVideoDirectorSystemPrompt | join | đầu system | Quy tắc viết cảnh | Storyboard, làm lại video | Không | Active, chèn vào 4 luồng |
| P46 | Đầu prompt video | [video-prompt.ts:71](../../../backend/infrastructure/video-prompt.ts#L71) | buildVideoGenerationPrompt | join | video | Quy chuẩn tạo video | Tạo video Studio, storyboard, cảnh | Không | Active |
| P47 | MODEL_HINTS | [video-prompt.ts:34](../../../backend/infrastructure/video-prompt.ts#L34) | buildVideoGenerationPrompt | JSON trong mã | video | Gợi ý theo model | Khoá trùng nhà cung cấp | Không | Chỉ khoá `muse` tới được; Veo, Kling, Seedance, Qwen, Wan không được dùng |
| P48 | Đuôi yêu cầu video | [video-jobs.ts:32](../../../shared/video-jobs.ts#L32) | videoRequestText | Template literal | video | Thời lượng, tỉ lệ, âm thanh | Hàng đợi video AI | Có, qua form | Active, không dùng đầu prompt video |
| P49 | Ảnh đính kèm cho `agy` | [agy.ts:209](../../../backend/modules/social/ai/agy.ts#L209) | askAgy | Ghép ở adapter | cuối prompt | Chỉ chỗ đọc tệp | Có tệp đính kèm | Không | Có điều kiện, thêm ở bước cuối |
| P50 | Vỏ tạo ảnh của `agy` | [agy.ts:225](../../../backend/modules/social/ai/agy.ts#L225) | makeAgyImage | Ghép ở adapter | đầu và cuối | Ép dùng công cụ tạo ảnh | Nhà cung cấp ảnh là `agy` | Không | Active khi dùng `agy` |
| P51 | Gộp vai thành một khối | [run.ts:136](../../../backend/modules/social/ai/webchat/run.ts#L136) | askWebChatMessages | Ghép ở adapter | mất role | Gửi qua ô chat | Mọi luồng Social nhiều vai | Không | Active, chỉ `assistant` có nhãn “Trợ lý:” |
| P52 | Đuôi ép JSON | [service.mts:184](../../../backend/modules/video-studio/service.mts#L184) | askAiJson | Ghép ở adapter | cuối prompt | Chỉ trả JSON | Không có `GEMINI_API_KEY` | Không | Active, lặp ý đã có trong system |
| P53 | Hỏi lại khi JSON sai | [service.mts:202](../../../backend/modules/video-studio/service.mts#L202) | callAiJson | Ghép ở adapter | user | Tự sửa JSON | JSON sai schema | Không | Có điều kiện |
| P54 | System kịch bản sản phẩm | [script.controller.mts:96](../../../backend/modules/video-studio/controllers/script.controller.mts#L96) | createScript | Literal | system | Kịch bản từ ảnh | `createType=product` | Không | Active |
| P55 | System kịch bản dài | [script.controller.mts:101](../../../backend/modules/video-studio/controllers/script.controller.mts#L101) | createScript | Literal | system | Video dài | `createType=long` | Không | Active |
| P56 | System kịch bản thường | [script.controller.mts:104](../../../backend/modules/video-studio/controllers/script.controller.mts#L104) | createScript | Literal | system | Video ngắn | Còn lại | Không | Active |
| P57 | User kịch bản | [script.controller.mts:108](../../../backend/modules/video-studio/controllers/script.controller.mts#L108) | createScript | join | user | Chủ đề, thời lượng | Mọi kịch bản | Qua form | Active |
| P58 | System nhiều góc | [angles.mts:22](../../../backend/modules/video-studio/angles.mts#L22) | angleSystemPrompt | Literal | system | Bốn góc bán hàng | Tạo theo góc | Không | Active |
| P59 | User nhiều góc | [angles.mts:32](../../../backend/modules/video-studio/angles.mts#L32) | angleUserPrompt | join | user | Dữ liệu sản phẩm | Tạo theo góc | Qua form | Active, lặp câu cấm bịa của system |
| P60 | Storyboard sản phẩm | [storyboard.controller.mts:52](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L52) | createStoryboard | Template literal | system + user | 9 cảnh | `createType=product` | Không | Active; nhánh “2 bảng” không chạy tới |
| P61 | Storyboard dài | [storyboard.controller.mts:94](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L94) | createStoryboard | Template literal | system + user | Cảnh 5–10 giây | `createType=long` | Không | Active |
| P62 | Storyboard thường | [storyboard.controller.mts:127](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L127) | createStoryboard | Template literal | system + user | 4–9 cảnh | Còn lại | Không | Active |
| P63 | Ảnh lưới storyboard | [storyboard.controller.mts:204](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L204) | createStoryboardSheet | join | ảnh | Lưới 3×3 | Bấm tạo bảng | Không | Active, trộn hai ngôn ngữ |
| P64 | Nội dung video từ lưới | [storyboard.controller.mts:282](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L282) | createStoryboardVideo | join | video | Danh sách shot | Bấm tạo video | Không | Active, lặp thời lượng và tỉ lệ |
| P65 | Ảnh từng cảnh | [storyboard.controller.mts:370](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L370) | prepareSceneMedia | join | ảnh | Khung đầu cảnh | Bấm tạo ảnh cảnh | Không | Active |
| P66 | Video từng cảnh | [storyboard.controller.mts:396](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L396) | prepareSceneMedia | join | video | Chuyển động cảnh | Bấm tạo video cảnh | Không | Active |
| P67 | Biến thể hook | [render.controller.mts:26](../../../backend/modules/video-studio/controllers/render.controller.mts#L26) | createHookVariants | Literal | system + user | Câu mở khác nhau | Bấm tạo biến thể | Không | Active |
| P68 | Nghiên cứu xu hướng | [trend-research.mts:290](../../../backend/modules/video-studio/trend-research.mts#L290) | buildResearchPrompt | join | một khối | Báo cáo và video mẫu | Bấm nghiên cứu | Qua form | Active |

## Phân loại

| Loại | Prompt |
|---|---|
| Không được dùng | Khoá Veo, Kling, Seedance, Qwen, Wan của `MODEL_HINTS` [video-prompt.ts:34](../../../backend/infrastructure/video-prompt.ts#L34). Nhánh “2 bảng storyboard” [storyboard.controller.mts:54](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L54), vì `sheetCount` luôn là 1 trong [create-helpers.mts](../../../backend/modules/video-studio/create-helpers.mts) |
| Bị thay hẳn khi có bản riêng | P01 bởi persona; P17 bởi `prompt` của kênh; P36 bởi `settings.aiPrompt`; P37 bởi `aiPrompt` của chiến dịch; P40 bởi prompt thử đồ riêng |
| Được chèn nhiều lần | P19, P20 ở mỗi bước trợ lý (tối đa 16); P09 ở cả lượt làm và lượt duyệt; P22 vào 9 luồng; P45 vào 4 luồng |
| Lặp ý trong cùng yêu cầu | “Chỉ trả JSON” ở system và P52; “Không bịa…” ở P58 và P59; thời lượng và tỉ lệ ở P46 và P64 |
| Chỉ có trong DB | P08 `aiNhiemVu`, kèm `aiModel` |
| Chỉ có qua API | P18 và cấu hình `lichTuDong` (`chuDe`, `model`, `tuDuyet`) [post-channels.controller.mts:21](../../../backend/modules/chat-hub/http/controllers/post-channels.controller.mts#L21) |
| Người dùng không sửa được | Mọi prompt trừ P01, P08, P18, P36, P37, P40 và phần dữ liệu của P02, P22 |
| Dùng ngoài dự kiến | P04 nằm trong lời khách; P09 tạo tài liệu rồi quay lại P05 qua kho tri thức; ghi nhớ của P22 đi vào nội dung công khai |

Không có prompt nào chỉ tồn tại trên UI. Không có prompt trong `backend/migrations`. Tệp mẫu `backend/demo` không chứa persona hay prompt riêng.

## Chỗ gọi AI không có prompt riêng

- Luật trả lời bình luận theo từ khoá và chăm sóc khách: dùng lại P26.
- Nhắc khách im lặng [drip.mts:195](../../../backend/modules/chat-hub/domain/drip.mts#L195): chữ cố định do chủ soạn, không gọi AI, nhưng được ghi với vai `bot` nên vào lịch sử của P05.
- Hỏi nhanh [reply-rules.mts:7](../../../backend/modules/chat-hub/domain/reply-rules.mts#L7), câu ngoài giờ, câu chờ, câu báo lỗi: chữ cố định, không gọi AI.

Danh mục được đối chiếu bằng tìm chữ trong `backend` và `shared` với các mẫu câu lệnh thường gặp và mọi lời gọi `askWebChat`, `askWebChatMessages`, `makeWebMedia`, `http.post` tới model.
