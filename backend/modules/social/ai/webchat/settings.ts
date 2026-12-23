/** Nhà cung cấp chạy bằng trình duyệt (cần tài khoản, chia tab). */
export type WebProvider = "chatgpt" | "gemini" | "muse";
/** `agy`: CLI chạy trên máy, không có tài khoản trong app (xem ai/agy.ts). */
export type Provider = WebProvider | "agy";
export const WEB_PROVIDERS: readonly WebProvider[] = ["chatgpt", "gemini", "muse"];
export const PROVIDERS: readonly Provider[] = [...WEB_PROVIDERS, "agy"];
export const PROVIDER_LABELS: Record<Provider, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  muse: "Muse (Meta)",
  agy: "Antigravity (agy)",
};

/** Mỗi việc dùng AI chọn nhà cung cấp riêng; tài khoản cùng loại tự cân bằng tải (pool.ts). */
export type Purpose = "research" | "write" | "media" | "video" | "tryon" | "rewrite";
export const PURPOSES: readonly Purpose[] = ["research", "write", "media", "video", "tryon", "rewrite"];

export interface AiSettings {
  provider: Provider | "";
  headless: boolean;
  browserPath: string;
  /** Số tab chạy song song mỗi tài khoản. */
  tabs: Record<WebProvider, number>;
  /** Số tài khoản cùng loại chạy song song. */
  maxAccounts: number;
}

const DEFAULT_TABS = 4;
const MAX_TABS = 12;
type Bag = Record<string, unknown>;

/** `agy` không tạo được video; viết lại cho nhiều nhóm cần nhiều tài khoản chạy song song. */
const AGY_PURPOSES: readonly Purpose[] = ["research", "write", "media", "tryon"];
export const isWebProvider = (v: unknown): v is WebProvider => WEB_PROVIDERS.includes(v as WebProvider);
export const providerAllowed = (v: unknown, purpose: Purpose): v is Provider => isWebProvider(v) || (v === "agy" && AGY_PURPOSES.includes(purpose));
const clampTabs = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_TABS, Math.max(1, n)) : DEFAULT_TABS;
};

/** `purpose` mặc định "rewrite" (đăng nhóm). Chưa lưu riêng cho việc đó thì dùng aiProvider cũ. */
export function readAiSettings(settings: Bag, purpose: Purpose = "rewrite"): AiSettings {
  const saved = (settings.aiTabs && typeof settings.aiTabs === "object" ? settings.aiTabs : {}) as Bag;
  const tabs = Object.fromEntries(WEB_PROVIDERS.map((p) => [p, saved[p] === undefined ? DEFAULT_TABS : clampTabs(saved[p])])) as Record<WebProvider, number>;
  const own = ((settings.aiUse as Bag | undefined)?.[purpose] ?? {}) as Bag;
  const hasOwn = providerAllowed(own.provider, purpose) || own.provider === "";
  // aiProvider chung áp cho mọi việc nên chỉ nhận nhà cung cấp web.
  const provider = hasOwn ? own.provider : isWebProvider(settings.aiProvider) ? settings.aiProvider : "";
  return {
    provider: providerAllowed(provider, purpose) ? provider : "",
    headless: settings.browserHeadless !== false,
    browserPath: typeof settings.browserPath === "string" ? settings.browserPath : "",
    tabs,
    maxAccounts: clampTabs(settings.aiMaxAccounts),
  };
}

/** Ghi các khoá thiết lập AI/trình duyệt từ body PATCH; giá trị không hợp lệ bị bỏ qua. */
export function applyAiPatch(settings: Bag, body: Bag): void {
  if (body.aiProvider === "" || isWebProvider(body.aiProvider)) settings.aiProvider = body.aiProvider;
  if (body.aiUse && typeof body.aiUse === "object") {
    const next = { ...((settings.aiUse as Bag | undefined) ?? {}) };
    for (const u of PURPOSES) {
      const v = (body.aiUse as Bag)[u] as Bag | undefined;
      if (v && (v.provider === "" || providerAllowed(v.provider, u))) next[u] = { provider: v.provider };
    }
    settings.aiUse = next;
  }
  if (typeof body.browserHeadless === "boolean") settings.browserHeadless = body.browserHeadless;
  if (typeof body.browserPath === "string") settings.browserPath = body.browserPath.trim();
  if (body.aiMaxAccounts !== undefined) settings.aiMaxAccounts = clampTabs(body.aiMaxAccounts);
  if (body.aiTabs && typeof body.aiTabs === "object") {
    const next = readAiSettings(settings).tabs;
    for (const p of WEB_PROVIDERS) if ((body.aiTabs as Bag)[p] !== undefined) next[p] = clampTabs((body.aiTabs as Bag)[p]);
    settings.aiTabs = next;
  }
}
