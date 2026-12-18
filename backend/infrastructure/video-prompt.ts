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
  "[VIDEO PROMPT DIRECTOR — TỐI ƯU CHO VEO 3 / KLING / SEEDANCE / MUSEAI / QWEN]",
  "Khi viết mô tả hình ảnh (visualPrompt) và mô tả chuyển động video (motionPrompt / prompt), BẮT BUỘC tuân thủ các quy tắc điện ảnh sau:",
  "1. Cấu trúc chuẩn mỗi cảnh (60–100 từ tiếng Anh, cô đọng, không dùng từ sáo rỗng như '8K, masterpiece, ultra-detailed'):",
  "   [Camera & Framing] + [Subject & Appearance] + [Action & Motion Endpoint] + [Environment & Lighting] + [Style & Mood] + [Audio/SFX].",
  "2. Luôn mở đầu bằng cỡ cảnh và chuyển động máy quay (vd: Close-up slow push-in, Eye-level tracking shot, Static locked-off medium shot) và nêu rõ điểm dừng chuyển động (Motion Endpoint) để tránh trôi/méo ở giây cuối.",
  "3. Giữ bối cảnh gọn trong 3–5 vật thể/chi tiết chính (tránh nhồi nhét gây nhiễu cho Kling/Veo).",
  "4. Với motionPrompt (Image-to-Video): KHÔNG mô tả lại ngoại hình tĩnh đã có trong ảnh gốc; tập trung vào chuyển động camera, hành động vật lý, thay đổi ánh sáng và micro-movement để khung hình luôn sống động.",
  "5. Nếu có âm thanh/thoại, tách rõ tiếng môi trường (ambient/SFX) và lời thoại đặt trong ngoặc kép.",
  "6. Luôn giữ nhất quán tuyệt đối sản phẩm/nhân vật, ánh sáng và bố cục; không biến dạng, không nhấp nháy, không chèn chữ/logo/watermark trừ khi kịch bản yêu cầu rõ.",
].join("\n");

const MODEL_HINTS: Record<string, string> = {
  veo3: "Target Veo 3: lock 4–8s pacing, lead with explicit camera & lens framing, separate natural ambient SFX cleanly.",
  veo: "Target Veo 3: lock 4–8s pacing, lead with explicit camera & lens framing, separate natural ambient SFX cleanly.",
  kling: "Target Kling: keep background focused on 3–5 key elements; for image-to-video describe only motion, camera, and lighting shifts.",
  seedance: "Target Seedance: keep active physical motion explicit; preserve reference subject fidelity across frames.",
  muse: "Target MuseAI: emphasize observable physical blocking, clear temporal beats, and strict character/product continuity.",
  museai: "Target MuseAI: emphasize observable physical blocking, clear temporal beats, and strict character/product continuity.",
  qwen: "Target Qwen/Wan: maintain clear hierarchy (Style → Subject → Environment → Motion Dynamics → Camera → Audio) with explicit pacing.",
  wan: "Target Qwen/Wan: maintain clear hierarchy (Style → Subject → Environment → Motion Dynamics → Camera → Audio) with explicit pacing.",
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
    "[DIRECTOR QUALITY & CONSISTENCY RULES — VEO 3 / KLING / SEEDANCE / MUSEAI / QWEN]",
    "- Framing & Camera: Controlled cinematic framing and smooth camera movement with a clear motion endpoint (no chaotic drift or late-clip warping).",
    mode === "storyboard-grid"
      ? "- Reference Lock (Storyboard Grid): Follow the attached storyboard panels in exact reading order (left-to-right, top-to-bottom), transitioning seamlessly between shots without ever showing grid lines, borders, or panel numbers."
      : mode === "image-to-video" || opts.hasReferenceImage
        ? "- Reference Lock (Image-to-Video): Start strictly from the attached reference frame; preserve exact subject/product geometry, colors, proportions, and lighting. Drive natural camera motion and realistic physical movement."
        : "- Scene Focus: Keep the environment clean and focused (3–5 core elements), with realistic lighting, depth, and subtle continuous micro-movement so the frame feels alive.",
    "- Audio & Guardrails: Natural physics, synchronized subtle ambient SFX matching visible motion. Maintain constant shape and texture throughout—no morphing, no flicker, no deformation, no unintended text, logos, or watermarks.",
    modelHint ? `- ${modelHint}` : "",
  ].filter(Boolean);

  if (!content) return headerLines.join("\n");
  return `${headerLines.join("\n")}\n\n[CONTENT PROMPT]\n${content}`;
}
