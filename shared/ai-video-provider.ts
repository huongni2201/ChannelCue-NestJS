export const WEB_PROVIDERS = ["chatgpt", "gemini", "muse"] as const;
export type WebProvider = typeof WEB_PROVIDERS[number];
export const isWebProvider = (v: unknown): v is WebProvider => WEB_PROVIDERS.some(id => id === v);

function field(source: unknown, key: string): unknown {
  return source && typeof source === "object" ? (source as Record<string, unknown>)[key] : undefined;
}

/** Video từng dùng chung lựa chọn ảnh, cấu hình chung hoặc nghiên cứu. */
export function videoProvider(settings: unknown): WebProvider | "" {
  const uses = field(settings, "aiUse");
  const saved = (key: string) => field(field(uses, key), "provider");
  for (const value of [saved("video"), saved("media")]) {
    if (isWebProvider(value)) return value;
    if (value === "") return "";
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
  return isWebProvider(saved) ? saved : "agy";
}
