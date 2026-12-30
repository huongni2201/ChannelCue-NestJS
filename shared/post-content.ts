// Loại bài và kênh đăng, dùng chung máy chủ và giao diện.

export type ContentType = "video" | "photo" | "post-video" | "album";
export type Channel = "facebook" | "tiktok" | "instagram";
/** Kênh app chưa tự đăng: chủ kênh tải tệp về đăng tay rồi đánh dấu. */
export type ManualChannel = Exclude<Channel, "facebook">;
export interface ManualPost { channel: ManualChannel; doneAt?: string }
export interface PostContent { contentType: ContentType; channels: Channel[] }

export const CHANNEL_LABELS: Record<Channel, string> = { facebook: "Facebook", tiktok: "TikTok", instagram: "Instagram" };

interface Spec { label: string; channels: readonly Channel[]; media: "image" | "video"; min: number; max: number; format: "photo" | "video" | "reel" }
export const CONTENT_TYPES: Record<ContentType, Spec> = {
  video: { label: "Video", channels: ["tiktok", "instagram", "facebook"], media: "video", min: 1, max: 1, format: "reel" },
  photo: { label: "Bài + ảnh", channels: ["facebook"], media: "image", min: 1, max: 10, format: "photo" },
  "post-video": { label: "Bài + video", channels: ["facebook"], media: "video", min: 1, max: 1, format: "video" },
  album: { label: "Nhiều ảnh + nội dung", channels: ["facebook", "instagram", "tiktok"], media: "image", min: 2, max: 10, format: "photo" },
};
export const CONTENT_KEYS = Object.keys(CONTENT_TYPES) as ContentType[];
export const DEFAULT_CONTENT: PostContent = { contentType: "photo", channels: ["facebook"] };

export const isContentType = (value: unknown): value is ContentType => typeof value === "string" && Object.hasOwn(CONTENT_TYPES, value);

/** Loại và kênh từ dữ liệu chưa tin cậy. Bỏ trống loại là Bài + ảnh, bỏ trống kênh là mọi kênh của loại đó. */
export function readContent(type: unknown, channels?: unknown): PostContent {
  if (type === undefined || type === null) return DEFAULT_CONTENT;
  if (!isContentType(type)) throw new Error("loại bài không hợp lệ");
  const allowed = CONTENT_TYPES[type].channels;
  if (channels === undefined) return { contentType: type, channels: [...allowed] };
  if (!Array.isArray(channels) || !channels.length) throw new Error("chọn ít nhất một kênh đăng");
  if (channels.some((c) => !allowed.includes(c))) throw new Error(`${CONTENT_TYPES[type].label} không đăng được lên kênh đã chọn`);
  return { contentType: type, channels: allowed.filter((c) => channels.includes(c)) };
}

/** Còn thiếu hoặc sai tệp gì so với loại bài; "" là đủ. Bài cũ không có loại thì không xét. */
export function mediaProblem(type: ContentType | undefined, media: readonly { type?: string }[] = []): string {
  if (!type) return "";
  const { label, media: kind, min, max } = CONTENT_TYPES[type];
  const name = kind === "video" ? "video" : "ảnh";
  if (media.some((m) => !m.type?.startsWith(`${kind}/`))) return `${label} chỉ nhận ${name}`;
  if (media.length < min) return `${label} cần ${min > 1 ? `ít nhất ${min}` : "một"} ${name}`;
  if (media.length > max) return `${label} nhận tối đa ${max} ${name}`;
  return "";
}

/** Dạng bài Facebook ứng với loại; chưa có tệp thì tạm là bài chữ. */
export const postFormat = (type: ContentType, media: readonly unknown[] = []): string => media.length ? CONTENT_TYPES[type].format : "status";

export const contentLabel = ({ contentType, channels }: PostContent): string => `${CONTENT_TYPES[contentType].label} · ${channels.map((c) => CHANNEL_LABELS[c]).join(", ")}`;

/** Loại và kênh đã lưu trên một ý, bài hay phiên; dữ liệu cũ là Bài + ảnh lên Facebook. */
export const contentOf = (saved: Partial<PostContent> | undefined): PostContent =>
  saved?.contentType && saved.channels ? { contentType: saved.contentType, channels: saved.channels } : DEFAULT_CONTENT;
