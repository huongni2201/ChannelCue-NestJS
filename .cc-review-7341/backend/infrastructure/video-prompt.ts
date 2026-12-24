/**
 * Chuẩn hóa tiền tố (prefix) đạo diễn prompt video cho hệ model tạo sinh
 * (Veo 3, Kling, Seedance, MuseAI, Qwen/Wan).
 *
 * Nguyên tắc: luôn đặt khối quy chuẩn điện ảnh + kiểm soát lỗi ở ĐẦU prompt,
 * sau đó mới nối phần prompt nội dung cụ thể của người dùng / kịch bản.
 */

export type VideoPromptMode = "single" | "image-to-video" | "storyboard-grid";

export interface VideoGenerationPromptOptions {
  duration?: number;
  aspectRatio?: string;
  mode?: VideoPromptMode;
  hasReferenceImage?: boolean;
  /** Tuỳ chọn gợi ý tinh chỉnh thêm theo model đích (vd: veo3, kling, seedance, muse, qwen). */
  targetModel?: string;
}

/**
 * Tiền tố đạo diễn đặt ở ĐẦU system prompt khi nhờ AI viết storyboard / danh sách cảnh
 * (visualPrompt, motionPrompt, shots[].prompt).
 */
export const VIDEO_STORYBOARD_DIRECTOR_PREFIX = [
  "[VIDEO PROMPT DIRECTOR]",
  "Giữ ý định, ngôn ngữ, lời thoại và cấu trúc JSON được yêu cầu. Viết theo thứ tự nhìn thấy trên màn hình.",
  "Mỗi cảnh ưu tiên một hành động chính, một hướng máy hoặc máy cố định. Mở bằng chi tiết gây chú ý liên quan đến chủ đề, kết bằng trạng thái rõ ràng.",
  "visualPrompt: mô tả bố cục khung đầu, cỡ cảnh, chủ thể, hướng sáng, màu chủ đạo và nền. Giữ đặc điểm nhận diện theo tư liệu.",
  "motionPrompt: tối đa 350 ký tự. Dùng động từ cụ thể. Tách chuyển động chủ thể khỏi chuyển động máy, nêu hướng, tốc độ và điểm dừng. Nếu máy đứng yên, giữ nguyên khung hình. Với ảnh gốc, chỉ mô tả thay đổi so với ảnh.",
  "Nếu chỉ có trường prompt, kết hợp bố cục và chuyển động trong một đoạn ngắn. Tuân thủ thời lượng mỗi cảnh, giữ vị trí vật thể và hướng chuyển động qua điểm cắt.",
  "Âm thanh theo hành động. Giữ nguyên câu thoại đã cho. Chỉ thêm chữ, logo mới hoặc lời đọc khi có yêu cầu. Không bịa giá, công dụng, kết quả thử nghiệm hay trải nghiệm khách hàng.",
].join("\n");

const MODEL_HINTS: Record<string, string> = {
  veo3: "Target Veo 3: lead with explicit camera & lens framing, separate natural ambient SFX cleanly.",
  veo: "Target Veo 3: lead with explicit camera & lens framing, separate natural ambient SFX cleanly.",
  kling: "Target Kling: keep background focused on 3–5 key elements; for image-to-video describe only motion, camera, and lighting shifts.",
  seedance: "Target Seedance: keep active physical motion explicit; preserve reference subject fidelity across frames.",
  muse: "Target MuseAI: emphasize observable physical blocking, clear temporal beats, and strict character/product continuity.",
  museai: "Target MuseAI: emphasize observable physical blocking, clear temporal beats, and strict character/product continuity.",
  qwen: "Target Qwen/Wan: use direct verbs, clear spatial relationships and natural movement consistent with the subject.",
  wan: "Target Qwen/Wan: use direct verbs, clear spatial relationships and natural movement consistent with the subject.",
};

/**
 * Gắn tiền tố đạo diễn vào ĐẦU system prompt sinh kịch bản/storyboard,
 * sau đó mới tới hướng dẫn nội dung & định dạng JSON hiện có.
 */
export function withVideoDirectorSystemPrompt(baseSystemPrompt: string): string {
  const base = String(baseSystemPrompt || "").trim();
  if (!base) return VIDEO_STORYBOARD_DIRECTOR_PREFIX;
  return `${VIDEO_STORYBOARD_DIRECTOR_PREFIX}\n\n${base}`;
}

/**
 * Dựng prompt hoàn chỉnh gửi sang AI tạo video:
 * luôn đặt phần quy chuẩn đạo diễn (specs, camera, motion endpoint, consistency guardrails) Ở ĐẦU,
 * theo sau là phần prompt nội dung cụ thể do người dùng / hệ thống cung cấp.
 */
export function buildVideoGenerationPrompt(
  contentPrompt: string,
  opts: VideoGenerationPromptOptions = {},
): string {
  const content = String(contentPrompt || "").trim();
  const ratio = String(opts.aspectRatio || "9:16").trim() || "9:16";
  const dur = Number.isFinite(opts.duration) && Number(opts.duration) > 0 ? Math.round(Number(opts.duration)) : undefined;
  const mode: VideoPromptMode = opts.mode ?? (opts.hasReferenceImage ? "image-to-video" : "single");
  const modelKey = String(opts.targetModel || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const modelHint = modelKey ? MODEL_HINTS[modelKey] : "";

  const headerLines = [
    `Hãy tạo MỘT video${dur ? ` dài khoảng ${dur} giây` : ""}, tỉ lệ khung hình ${ratio}. Chỉ tạo video, không giải thích.`,
    "[DIRECTOR QUALITY & CONSISTENCY RULES]",
    "- Follow the brief and its timing. For each shot, favor one readable action and one camera move or a locked camera. Distinguish subject motion from camera motion. Keep a locked shot still. Use observable beats and finish on a clear final frame.",
    mode === "storyboard-grid"
      ? "- Reference Lock (Storyboard Grid): Read panels left to right, top to bottom. Match the supplied shot times. Carry screen direction, hand positions and light across cuts. Show full-frame shots without grid lines or panel numbers."
      : mode === "image-to-video" || opts.hasReferenceImage
        ? "- Reference Lock (Image-to-Video): Start from the supplied image. Preserve shape, label, colors and proportions. Animate only the requested changes, with believable contact, inertia and shadows."
        : "- Scene Focus: Establish framing, subject and light direction immediately. Keep the main action in focus against a simple background with a consistent palette.",
    "- Preserve supplied dialogue verbatim. Respect silence and audio cues. Sync requested sounds to visible events. Add captions, new branding or speech only when requested. Never invent product claims.",
    modelHint ? `- ${modelHint}` : "",
  ].filter(Boolean);

  if (!content) return headerLines.join("\n");
  return `${headerLines.join("\n")}\n\n[CONTENT PROMPT]\n${content}`;
}
