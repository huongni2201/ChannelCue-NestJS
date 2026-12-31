import { AGY_MODELS, AI_PURPOSES, defaultTaskModel, taskModel, taskProvider, type AiPurpose } from "@shared/ai-video-provider";
import { AI_LABELS, AI_TASKS, AI_TASK_LABELS, REVIEW_AIS, REVIEW_MODELS, reviewModel, type AiTask, type ReviewAI } from "@shared/content-review";
import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { SOCIAL_TASKS } from "@/features/ai-inspector/format";

const PROVIDERS = [["gemini", "Gemini"], ["muse", "Muse (Meta)"]] as const;
const DEFAULT_TABS = 4;
const DEFAULT_ACCOUNTS = 4;

const TITLES: Record<AiPurpose, string> = {
  research: "Nghiên cứu (bài viết & video)",
  write: "Viết bài (Javis)",
  media: "Tạo ảnh",
  video: "Tạo video",
  tryon: "Thay đổi trang phục",
  rewrite: "Viết lại bài đăng nhóm",
};

const MODEL_LABELS: Record<string, string> = {
  ...SOCIAL_TASKS,
  // Các lời gọi chỉ ghi loại tác vụ, không có tên việc riêng.
  rewrite: "Viết lại bài đăng nhóm (tránh spam)", media: "Tạo ảnh (Studio)", tryon: "Thay đổi trang phục",
  research: "Kịch bản Video Studio và việc khác",
  "video-edit": "Ghép & dựng video (bước 5)",
};
const GROUPED: [title: string, keys: string[]][] = [
  ["Bài đăng", ["post", "post-scheduled", "post-adapt", "rewrite", "competitor-remake", "ideas"]],
  ["Khách hàng", ["reply-suggest", "comment", "lead-scan", "lead-reply", "outreach", "remarketing", "chat-test"]],
  ["Nghiên cứu và video", ["market-research", "video-trend", "video-script", "video-edit", "research"]],
  ["Ảnh và trợ lý", ["post-image", "media", "tryon", "agent"]],
];
// Việc mới chưa xếp nhóm vẫn hiện ra để chọn được.
const UNGROUPED = Object.keys(MODEL_LABELS).filter(key => !GROUPED.some(([, keys]) => keys.includes(key)));
const MODEL_GROUPS: typeof GROUPED = UNGROUPED.length ? [...GROUPED, ["Khác", UNGROUPED]] : GROUPED;

const modelName = (id: string) => (AGY_MODELS.find(([model]) => model === id)?.[1] ?? id).replace(/[()]/g, "");

const REVIEW_DEFAULTS: Record<ReviewAI, string> = { chatgpt: "theo Codex CLI", agy: modelName(defaultTaskModel("write")), claude: "theo Claude CLI" };

interface Draft {
  models?: Record<string, string>;
  /** Khóa `việc:AI`. */
  reviewModels?: Record<string, string>;
  providers?: Partial<Record<AiPurpose, string>>;
  headless?: boolean;
  accounts?: string;
  tabs?: Record<string, string>;
}

export function AiSettingsCards() {
  const { state, reload } = useApp();
  const settings = state?.settings;
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const providerFor = (id: AiPurpose) => draft.providers?.[id] ?? taskProvider(settings, id);
  const modelFor = (key: string) => draft.models?.[key] ?? taskModel(settings, key);
  const reviewModelFor = (task: AiTask, ai: ReviewAI) => draft.reviewModels?.[`${task}:${ai}`] ?? reviewModel(settings?.reviewModels, task, ai);
  const headless = draft.headless ?? (settings?.browserHeadless !== false);
  const accounts = draft.accounts ?? String(settings?.aiMaxAccounts ?? DEFAULT_ACCOUNTS);
  const tabsFor = (key: string) => draft.tabs?.[key] ?? String(settings?.aiTabs?.[key] ?? DEFAULT_TABS);

  const save = async () => {
    if (saving || !settings) return;
    setSaving(true);
    setError("");
    try {
      await api("PATCH", "/api/settings", {
        aiUse: Object.fromEntries(AI_PURPOSES.map(id => [id, { provider: providerFor(id) }])),
        aiModels: Object.fromEntries(Object.keys(MODEL_LABELS).map(key => [key, modelFor(key)])),
        reviewModels: Object.fromEntries(AI_TASKS.map(task => [task, Object.fromEntries(REVIEW_AIS.map(ai => [ai, reviewModelFor(task, ai)]))])),
        browserHeadless: headless,
        aiMaxAccounts: Number(accounts),
        aiTabs: Object.fromEntries(PROVIDERS.map(([key]) => [key, Number(tabsFor(key))])),
      });
      await reload();
      setDraft({});
      toast("Đã lưu cài đặt AI và trình duyệt");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể lưu. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="px-4 py-3 md:px-5 md:py-3">
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset className="min-w-0" disabled={saving || !settings}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">Nhà cung cấp AI</h3>
            {state?.agyReady !== undefined && <Badge variant={state.agyReady ? "ok" : "warn"}>{state.agyReady ? "agy đã cài" : "Chưa cài agy"}</Badge>}
            {state?.codexReady !== undefined && <Badge variant={state.codexReady ? "ok" : "warn"}>{state.codexReady ? "Codex đã cài" : "Chưa cài Codex"}</Badge>}
          </div>
          <div className="grid gap-x-8 xl:grid-cols-2">
            {AI_PURPOSES.map(id => {
              const provider = providerFor(id);
              const count = state?.accounts?.filter(a => a.platform === provider).length ?? 0;
              return (
                <div key={id} className="grid min-w-0 items-center gap-x-3 gap-y-1 border-t border-border py-2 sm:grid-cols-[1fr_14rem]">
                  <label htmlFor={`ai-${id}`} className="text-[13px] font-medium">
                    {TITLES[id]}
                    {provider && provider !== "agy" && provider !== "codex" && (
                      <span className={`block text-xs font-normal ${count ? "text-muted-foreground" : "text-warning"}`}>
                        {count ? `${count} tài khoản` : "Chưa có tài khoản · Thêm kênh"}
                      </span>
                    )}
                  </label>
                  <Select id={`ai-${id}`} value={provider}
                    onChange={e => setDraft({ ...draft, providers: { ...draft.providers, [id]: e.target.value } })}>
                    {id === "video" ? <option value="">Chưa chọn</option> : <>
                      <option value="agy">Antigravity (agy)</option>
                      <option value="codex">Codex CLI</option>
                    </>}
                    {PROVIDERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </Select>
                </div>
              );
            })}
          </div>
          <p className="border-t border-border py-2 text-xs text-muted-foreground">Mặc định dùng agy, trừ video. Khi viết kèm ảnh, agy được đọc tệp ngoài các thư mục nhạy cảm. Hàng đợi dùng lựa chọn Tạo video cho các yêu cầu mới.</p>
          <details className="border-t border-border py-2">
            <summary className="cursor-pointer text-[13px] font-semibold">
              Model agy cho từng việc
              <span className="ml-2 font-normal text-muted-foreground">{Object.keys(MODEL_LABELS).filter(modelFor).length} việc chọn riêng</span>
            </summary>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">Việc dễ chọn model nhẹ, việc khó chọn model mạnh. Chỉ có tác dụng khi việc đó chạy bằng Antigravity (agy).</p>
            <div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-4">
              {MODEL_GROUPS.map(([title, keys]) => (
                <section key={title} aria-label={title} className="min-w-0 rounded-lg border border-border px-3 pb-3 pt-2.5">
                  <h4 className="text-[13px] font-semibold">{title}</h4>
                  {keys.map(key => (
                    <label key={key} className="mt-2.5 block text-xs font-medium text-muted-foreground">
                      {MODEL_LABELS[key]}
                      <Select className={`mt-1 w-full text-[13px] ${modelFor(key) ? "border-primary font-semibold text-foreground" : "text-muted-foreground"}`}
                        value={modelFor(key)} onChange={e => setDraft({ ...draft, models: { ...draft.models, [key]: e.target.value } })}>
                        <option value="">Mặc định ({modelName(defaultTaskModel(key))})</option>
                        {AGY_MODELS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </Select>
                    </label>
                  ))}
                </section>
              ))}
            </div>
          </details>
          <details className="border-t border-border py-2">
            <summary className="cursor-pointer text-[13px] font-semibold">
              Model hội đồng AI cho từng việc
              <span className="ml-2 font-normal text-muted-foreground">{AI_TASKS.flatMap(task => REVIEW_AIS.filter(ai => reviewModelFor(task, ai))).length} ô chọn riêng</span>
            </summary>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">Mỗi việc dùng model của AI đang ngồi ghế đó. Áp dụng từ lượt kế tiếp. Gói của bạn không có model đã chọn thì lượt đó báo lỗi, không tự đổi model. Mức trong ngoặc càng cao càng lâu và tốn hạn mức.</p>
            <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
              {AI_TASKS.map(task => (
                <section key={task} aria-label={AI_TASK_LABELS[task]} className="min-w-0 rounded-lg border border-border px-3 pb-3 pt-2.5">
                  <h4 className="text-[13px] font-semibold">{AI_TASK_LABELS[task]}</h4>
                  {REVIEW_AIS.map(ai => (
                    <label key={ai} className="mt-2.5 block text-xs font-medium text-muted-foreground">
                      {AI_LABELS[ai]}
                      <Select className={`mt-1 w-full text-[13px] ${reviewModelFor(task, ai) ? "border-primary font-semibold text-foreground" : "text-muted-foreground"}`}
                        value={reviewModelFor(task, ai)} onChange={e => setDraft({ ...draft, reviewModels: { ...draft.reviewModels, [`${task}:${ai}`]: e.target.value } })}>
                        <option value="">Mặc định ({REVIEW_DEFAULTS[ai]})</option>
                        {REVIEW_MODELS[ai].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </Select>
                    </label>
                  ))}
                </section>
              ))}
            </div>
          </details>
          {state?.agyReady === false && <p className="mb-2 text-warning">Để dùng Antigravity, cài CLI rồi chạy <code>agy login</code>.</p>}
          {state?.codexReady === false && <p className="mb-2 text-warning">Để dùng Codex, cài CLI rồi chạy <code>codex login</code>.</p>}
          <div className="mt-3 grid items-end gap-3 lg:grid-cols-[auto_1fr_auto]">
            <div>
              <h3 className="mb-1 text-sm font-semibold">Trình duyệt AI web</h3>
              <Checkbox className="min-h-9" checked={headless} onChange={e => setDraft({ ...draft, headless: e.target.checked })}>Chạy ẩn</Checkbox>
            </div>
            <div className="grid grid-cols-2 items-end gap-2 text-[13px] font-medium text-muted-foreground sm:grid-cols-[1.4fr_repeat(3,1fr)]">
              <label>Tài khoản song song
                <Input className="mt-1" type="number" required min={1} max={12} value={accounts}
                  onChange={e => setDraft({ ...draft, accounts: e.target.value })} />
              </label>
              {PROVIDERS.map(([key, label]) => (
                <label key={key}>Tab {label}
                  <Input className="mt-1" type="number" required min={1} max={12} value={tabsFor(key)}
                    onChange={e => setDraft({ ...draft, tabs: { ...draft.tabs, [key]: e.target.value } })} />
                </label>
              ))}
            </div>
            <Button type="submit" variant="default">{saving ? "Đang lưu…" : "Lưu cài đặt AI"}</Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Mỗi nhà cung cấp chạy 1–12 tài khoản song song, mỗi tài khoản mở 1–12 tab. Đặt quá cao có thể bị giới hạn tốc độ.</p>
          {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        </fieldset>
      </form>
    </Card>
  );
}
