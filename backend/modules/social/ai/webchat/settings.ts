import { WEB_PROVIDERS, isWebProvider, taskProvider, AI_PURPOSES, isAgyModel, type AiPurpose, type WebProvider } from "../../../../../shared/ai-video-provider.js";
import { AI_TASKS, REVIEW_AIS, reviewModel } from "../../../../../shared/content-review.js";
export { WEB_PROVIDERS, isWebProvider, type WebProvider };
/** `agy`, `codex`: CLI chạy trên máy, không có tài khoản trong app (xem ai/agy.ts, ai/codex.ts). */
export type CliProvider = "agy" | "codex";
export type Provider = WebProvider | CliProvider;
export const PROVIDERS: readonly Provider[] = [...WEB_PROVIDERS, "agy", "codex"];
export const isCliProvider = (v: unknown): v is CliProvider => v === "agy" || v === "codex";
export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: "Gemini",
  muse: "Muse (Meta)",
  agy: "Antigravity (agy)",
  codex: "Codex CLI",
};

export type Purpose = AiPurpose;
const PURPOSES = AI_PURPOSES;

interface AiSettings {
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

export const providerAllowed = (v: unknown, purpose: Purpose): v is Provider => isWebProvider(v) || (purpose !== "video" && isCliProvider(v));
/** Số lượt agy chạy song song (`settings.aiParallel`): 1–12, giá trị lạ thì 4. */
export const parallelLimit = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return n >= 1 ? Math.min(12, n) : 4;
};

const clampTabs = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_TABS, Math.max(1, n)) : DEFAULT_TABS;
};

/** Giữ lựa chọn video cũ, kể cả khi trước đây video dùng chung cấu hình ảnh. */
export function readAiSettings(settings: Bag, purpose: Purpose = "rewrite"): AiSettings {
  const saved = (settings.aiTabs && typeof settings.aiTabs === "object" ? settings.aiTabs : {}) as Bag;
  const tabs = Object.fromEntries(WEB_PROVIDERS.map((p) => [p, saved[p] === undefined ? DEFAULT_TABS : clampTabs(saved[p])])) as Record<WebProvider, number>;
  return {
    provider: taskProvider(settings, purpose),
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
      if (v && ((u === "video" && v.provider === "") || providerAllowed(v.provider, u))) next[u] = { provider: v.provider };
    }
    settings.aiUse = next;
  }
  if (body.aiModels && typeof body.aiModels === "object") {
    const next = { ...((settings.aiModels as Bag | undefined) ?? {}) };
    for (const [task, model] of Object.entries(body.aiModels as Bag)) {
      if (!/^[a-z-]{1,40}$/.test(task)) continue;
      if (model === "") delete next[task];
      else if (isAgyModel(model)) next[task] = model;
    }
    settings.aiModels = next;
  }
  if (body.reviewModels && typeof body.reviewModels === "object") {
    settings.reviewModels = Object.fromEntries(AI_TASKS.map((task) => [task, Object.fromEntries(REVIEW_AIS.flatMap((ai) => {
      const sent = (body.reviewModels as Record<string, Bag | undefined>)[task]?.[ai];
      const model = sent === "" ? "" : reviewModel(body.reviewModels, task, ai) || reviewModel(settings.reviewModels, task, ai);
      return model ? [[ai, model]] : [];
    }))]));
  }
  if (typeof body.browserHeadless === "boolean") settings.browserHeadless = body.browserHeadless;
  if (typeof body.browserPath === "string") settings.browserPath = body.browserPath.trim();
  if (body.aiMaxAccounts !== undefined) settings.aiMaxAccounts = clampTabs(body.aiMaxAccounts);
  if (body.aiParallel !== undefined) settings.aiParallel = parallelLimit(body.aiParallel);
  if (body.aiTabs && typeof body.aiTabs === "object") {
    const next = readAiSettings(settings).tabs;
    for (const p of WEB_PROVIDERS) if ((body.aiTabs as Bag)[p] !== undefined) next[p] = clampTabs((body.aiTabs as Bag)[p]);
    settings.aiTabs = next;
  }
}
