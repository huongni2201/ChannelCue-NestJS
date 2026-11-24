export type Provider = "chatgpt" | "gemini" | "muse";
export const PROVIDERS: readonly Provider[] = ["chatgpt", "gemini", "muse"];

export interface AiSettings {
  provider: Provider | "";
  accountId: string;
  headless: boolean;
  browserPath: string;
  tabs: Record<Provider, number>;
}

const DEFAULT_TABS = 4;
const MAX_TABS = 12;
type Bag = Record<string, unknown>;

const isProvider = (v: unknown): v is Provider => PROVIDERS.includes(v as Provider);
const clampTabs = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_TABS, Math.max(1, n)) : DEFAULT_TABS;
};

export function readAiSettings(settings: Bag): AiSettings {
  const saved = (settings.aiTabs && typeof settings.aiTabs === "object" ? settings.aiTabs : {}) as Bag;
  const tabs = Object.fromEntries(PROVIDERS.map((p) => [p, saved[p] === undefined ? DEFAULT_TABS : clampTabs(saved[p])])) as Record<Provider, number>;
  return {
    provider: isProvider(settings.aiProvider) ? settings.aiProvider : "",
    accountId: typeof settings.aiAccountId === "string" ? settings.aiAccountId : "",
    headless: settings.browserHeadless !== false,
    browserPath: typeof settings.browserPath === "string" ? settings.browserPath : "",
    tabs,
  };
}

/** Ghi các khoá thiết lập AI/trình duyệt từ body PATCH; giá trị không hợp lệ bị bỏ qua. */
export function applyAiPatch(settings: Bag, body: Bag): void {
  if (body.aiProvider === "" || isProvider(body.aiProvider)) settings.aiProvider = body.aiProvider;
  if (typeof body.aiAccountId === "string") settings.aiAccountId = body.aiAccountId.trim();
  if (typeof body.browserHeadless === "boolean") settings.browserHeadless = body.browserHeadless;
  if (typeof body.browserPath === "string") settings.browserPath = body.browserPath.trim();
  if (body.aiTabs && typeof body.aiTabs === "object") {
    const next = readAiSettings(settings).tabs;
    for (const p of PROVIDERS) if ((body.aiTabs as Bag)[p] !== undefined) next[p] = clampTabs((body.aiTabs as Bag)[p]);
    settings.aiTabs = next;
  }
}
