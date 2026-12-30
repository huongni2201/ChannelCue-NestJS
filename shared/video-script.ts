// Khuôn video sản phẩm và độ dài lời đọc, dùng chung cho máy chủ và trang Tạo video.

/** Mỗi clip một ảnh storyboard 2×2 = 4 cảnh. */
export const CLIP_GRID = 2;
export const SHOTS_PER_CLIP = CLIP_GRID * CLIP_GRID;

export const PRODUCT_SECONDS = [10, 15, 30, 60] as const;
export type ProductSeconds = (typeof PRODUCT_SECONDS)[number];

/** Số clip gửi AI video: mỗi clip 7,5–10 giây vì AI video chỉ làm tốt clip ngắn (xem `clipSec` ở video-jobs.ts). */
export const PRODUCT_CLIPS: Record<ProductSeconds, number> = { 10: 1, 15: 2, 30: 4, 60: 8 };
export const MAX_CLIPS = 8;

/** Cạnh ngắn (px) của bản dựng cuối: 720p hoặc 1080p. */
export const RESOLUTIONS = [720, 1080] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

/** Ảnh người dùng đưa lên là một món giữ y hệt mọi cảnh (`item`), hay nhiều nơi/hoạt động, mỗi cảnh một ảnh (`scenes`). */
export type ImageUse = "item" | "scenes";

/** Tốc độ đọc tự nhiên: tiếng Việt tính theo tiếng (âm tiết), tiếng Anh theo từ. */
const wordsPerSecond = (language: unknown) => (language === "en" ? 2.5 : 4.5);
export const maxWords = (seconds: number, language: unknown = "vi") => Math.floor(seconds * wordsPerSecond(language));
export const countWords = (...parts: unknown[]) => parts.map((p) => String(p ?? "")).join(" ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;

/** Đọc nhanh hơn một chút vẫn nghe được: quá mức này mới coi là dài. */
export const tooManyWords = (words: number, seconds: number, language?: unknown) => words > maxWords(seconds, language) * 1.15;
