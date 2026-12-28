// Định dạng và nhãn tiếng Việt. Thuần (test bằng node): chỉ `import type`.
// Luật chung: thiếu số liệu thì "Unknown", không bao giờ 0.
import type { CaptureBoundary, ExternalStatus, SegmentCategory, TraceOutcome, TraceStatus, UsageSource, SocialTask } from "@shared/ai-inspector";

export const UNKNOWN = "Unknown";
type Num = number | null | undefined;

const nf = (n: number, digits = 2) => n.toLocaleString("vi-VN", { maximumFractionDigits: digits });
export const fmtNumber = (n: Num) => n == null ? UNKNOWN : nf(n);
export const fmtMs = (n: Num) => n == null ? UNKNOWN : n < 1000 ? `${nf(n, 0)} ms` : `${nf(n / 1000, 1)} s`;
export const fmtVnd = (n: Num) => n == null ? UNKNOWN : `${nf(n)} ₫`;
export const fmtBytes = (n: Num) => n == null ? UNKNOWN : n < 1024 ? `${nf(n, 0)} B` : n < 1024 * 1024 ? `${nf(n / 1024, 1)} KB` : `${nf(n / 1024 / 1024, 1)} MB`;
/** `ratio` 0..1 */
export const fmtPercent = (ratio: Num) => ratio == null ? UNKNOWN : `${nf(ratio * 100, 1)}%`;
export const fmtTime = (at: Num) => at == null ? UNKNOWN : new Date(at).toLocaleString("vi-VN", { hour12: false });

export const usageLabel = (source: UsageSource) => ({ provider: "Actual", estimated: "Estimated", unknown: UNKNOWN })[source];

export const STATUS_LABELS: Record<TraceStatus, string> = { running: "Đang chạy", completed: "Hoàn tất", failed: "Lỗi", interrupted: "Bị ngắt" };
export const OUTCOME_LABELS: Record<TraceOutcome, string> = {
  ai: "AI trả lời", cache: "Lấy từ đệm", quick_answer: "Hỏi nhanh", hold: "Giữ lại chờ người", fallback_reply: "Câu dự phòng",
  silent: "Im lặng", error: "Lỗi", none: "Không trả lời",
};
// Mã `source` mà backend ghi -> [việc AI làm, khu vực]. Mã mới chưa khai báo thì hiện nguyên mã.
export const SOCIAL_TASKS: Record<SocialTask, string> = {
  agent: "Trợ lý AI làm việc", post: "Viết bài đăng", "post-scheduled": "Viết bài theo lịch", "post-adapt": "Chỉnh bài cho từng nền tảng",
  "post-image": "Tạo ảnh cho bài", ideas: "Tìm ý tưởng bài", "reply-suggest": "Gợi ý trả lời khách",
  "chat-test": "Chatbot trả lời thử", comment: "Viết bình luận", "competitor-remake": "Viết lại bài đối thủ",
  "market-research": "Nghiên cứu thị trường", "video-script": "Viết kịch bản video", "video-trend": "Nghiên cứu xu hướng video",
  remarketing: "Viết tin nhắc lại khách", outreach: "Soạn tin tiếp cận", "lead-scan": "Lọc khách tiềm năng",
  "lead-reply": "Viết lại câu trả lời khách",
};
const SOURCE_LABELS: Record<string, [task: string, area: string]> = {
  ...Object.fromEntries(Object.entries(SOCIAL_TASKS).map(([key, task]): [string, [string, string]] => [`social.${key}`, [task, "Mạng xã hội"]])),
  "social.research": ["Nghiên cứu", "Mạng xã hội"], "social.write": ["Viết nội dung", "Mạng xã hội"],
  "social.rewrite": ["Viết lại nội dung", "Mạng xã hội"], "social.media": ["Tạo ảnh", "Mạng xã hội"],
  "social.video": ["Tạo video", "Mạng xã hội"], "social.tryon": ["Thay trang phục", "Mạng xã hội"],
  "chat-hub.reply": ["Trả lời khách", "Chat Hub"], "chat-hub.ai-staff": ["Nhân viên AI làm việc", "Chat Hub"],
  "chat-hub.post-scheduler": ["Soạn bài hẹn giờ", "Chat Hub"],
  "video-studio.video": ["Tạo video", "Video Studio"], "video-studio.ai-json": ["Soạn kịch bản, dữ liệu video", "Video Studio"],
  playground: ["Chạy thử prompt", "Playground"],
};
export const sourceLabel = (source: string): [task: string, area: string] => SOURCE_LABELS[source] ?? [source, ""];

export const CATEGORY_LABELS: Record<SegmentCategory, string> = {
  system: "Hệ thống", developer: "Developer", default_instruction: "Chỉ dẫn mặc định", custom_instruction: "Chỉ dẫn riêng",
  persona: "Vai trò bot", business_rule: "Luật kinh doanh", rag: "Tài liệu", external_data: "Dữ liệu ngoài",
  customer_profile: "Hồ sơ khách", memory: "Bộ nhớ", history: "Lịch sử chat", tool_definition: "Mô tả công cụ",
  tool_result: "Kết quả công cụ", user_message: "Tin của khách", output_contract: "Định dạng đầu ra",
  fallback_instruction: "Dự phòng", unknown: "Chưa rõ nguồn",
};
export const EXTERNAL_LABELS: Record<ExternalStatus, string> = {
  ok: "Có dữ liệu", empty: "Không có dữ liệu", not_connected: "Chưa kết nối", forbidden: "Không có quyền", timeout: "Quá thời gian chờ", error: "Lỗi",
};

export const BOUNDARY_NOTES: Record<CaptureBoundary, string> = {
  "revidapi-kenh-chat-body": "Đây là body HTTP gửi tới RevidAPI. Máy chủ RevidAPI tự thêm prompt hệ thống riêng của nó; phần đó ChannelCue không nhìn thấy được.",
  "openai-chat-body": "Đây là body HTTP gửi tới API chat. Phần nhà cung cấp tự thêm phía máy chủ (nếu có) không nhìn thấy được.",
  "agy-stdin": "Đây là chuỗi ghi vào agy CLI qua stdin. agy tự thêm chỉ dẫn hệ thống riêng; phần đó không nhìn thấy được.",
  "codex-stdin": "Đây là chuỗi ghi vào Codex CLI qua stdin. Codex tự thêm chỉ dẫn hệ thống riêng; phần đó không nhìn thấy được.",
  "claude-stdin": "Đây là chuỗi ghi vào Claude CLI qua stdin. Claude tự thêm chỉ dẫn hệ thống riêng; phần đó không nhìn thấy được.",
  "webchat-composer": "Đây là chuỗi gõ vào ô soạn của web chat (Gemini, Muse). Trang web tự thêm chỉ dẫn hệ thống riêng; phần đó không nhìn thấy được.",
  "gemini-api-body": "Đây là body gửi Gemini API. Phần Google tự thêm phía máy chủ không nhìn thấy được.",
  "media-prompt": "Đây là prompt gửi dịch vụ tạo ảnh/video. Dịch vụ có thể viết lại prompt phía máy chủ; phần đó không nhìn thấy được.",
};
/** Các đường gọi chỉ gửi một chuỗi chữ, không có danh sách message. */
export const TEXT_BOUNDARIES: ReadonlySet<CaptureBoundary> = new Set<CaptureBoundary>(["agy-stdin", "codex-stdin", "claude-stdin", "webchat-composer", "media-prompt"]);
