export const WEB_PROVIDERS = ["gemini", "muse"] as const;
export type WebProvider = typeof WEB_PROVIDERS[number];
export const isWebProvider = (v: unknown): v is WebProvider => WEB_PROVIDERS.some(id => id === v);

function field(source: unknown, key: string): unknown {
  return source && typeof source === "object" ? (source as Record<string, unknown>)[key] : undefined;
}

/** Video từng dùng chung lựa chọn ảnh, cấu hình chung hoặc nghiên cứu. */
function videoProvider(settings: unknown): WebProvider | "" {
  const uses = field(settings, "aiUse");
  const saved = (key: string) => field(field(uses, key), "provider");
  for (const value of [saved("video"), saved("media")]) {
    if (isWebProvider(value)) return value;
    // ChatGPT web đã bỏ và Codex không tạo video: để chủ chọn lại, không tự chuyển nơi tốn lượt.
    if (value === "" || value === "chatgpt") return "";
  }
  for (const value of [field(settings, "aiProvider"), saved("research")]) {
    if (isWebProvider(value)) return value;
  }
  return "";
}

export const AI_PURPOSES = ["research", "write", "media", "video", "tryon", "rewrite"] as const;
export type AiPurpose = typeof AI_PURPOSES[number];

export function taskProvider(settings: unknown, purpose: AiPurpose) {
  if (purpose === "video") return videoProvider(settings);
  const saved = field(field(field(settings, "aiUse"), purpose), "provider");
  // Lựa chọn ChatGPT web cũ chạy bằng Codex CLI.
  if (saved === "codex" || saved === "chatgpt") return "codex";
  return isWebProvider(saved) ? saved : "agy";
}

/** Model agy chọn được theo việc (lấy từ `agy models`); agy đổi danh sách thì sửa ở đây. */
export const AGY_MODELS = [
  ...["low", "medium", "high", "xhigh"].flatMap((level) => [
    [`gemini-helium-${level}`, `Gemini Helium (${level})`],
    [`gemini-4-neon-${level}`, `Gemini Neon (${level})`],
    [`gemini-4-hydrogen-${level}`, `Gemini Hydrogen (${level})`],
  ]),
  ...["low", "medium", "high"].flatMap((level) => [
    [`gemini-4-carbon-${level}`, `Gemini Carbon (${level})`],
    [`claude-sonnet-5-5-${level}`, `Claude Sonnet 5.5 (${level})`],
    [`claude-opus-5-5-${level}`, `Claude Opus 5.5 (${level})`],
  ]),
].sort((a, b) => a[1].localeCompare(b[1])) as [id: string, label: string][];

export const isAgyModel = (v: unknown): v is string => AGY_MODELS.some(([id]) => id === v);

// Việc chăm khách: câu ngắn, mặc định chạy model nhẹ.
const LIGHT_TASKS = ["reply-suggest", "comment", "lead-scan", "lead-reply", "outreach", "remarketing", "chat-test"];

/** Model dùng khi chủ chưa chọn riêng cho việc đó. */
export const defaultTaskModel = (task: string): string => LIGHT_TASKS.includes(task) ? "gemini-helium-medium" : "gemini-4-neon-medium";

/** Model riêng của một việc (hoặc loại tác vụ khi lời gọi không ghi việc); "" là dùng mặc định. */
export function taskModel(settings: unknown, task: string): string {
  const saved = field(field(settings, "aiModels"), task);
  return isAgyModel(saved) ? saved : "";
}
