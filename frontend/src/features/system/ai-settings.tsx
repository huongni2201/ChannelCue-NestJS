import { AI_PURPOSES, taskProvider, type AiPurpose } from "@shared/ai-video-provider";
import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";

const PROVIDERS = [["chatgpt", "ChatGPT"], ["gemini", "Gemini"], ["muse", "Muse (Meta)"]] as const;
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

interface Draft {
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
          </div>
          <div className="grid gap-x-8 xl:grid-cols-2">
            {AI_PURPOSES.map(id => {
              const provider = providerFor(id);
              const count = state?.accounts?.filter(a => a.platform === provider).length ?? 0;
              return (
                <div key={id} className="grid min-w-0 items-center gap-x-3 gap-y-1 border-t border-border py-2 sm:grid-cols-[1fr_14rem]">
                  <label htmlFor={`ai-${id}`} className="text-[13px] font-medium">
                    {TITLES[id]}
                    {provider && provider !== "agy" && (
                      <span className={`block text-xs font-normal ${count ? "text-muted-foreground" : "text-warning"}`}>
                        {count ? `${count} tài khoản` : "Chưa có tài khoản · Thêm kênh"}
                      </span>
                    )}
                  </label>
                  <Select id={`ai-${id}`} value={provider}
                    onChange={e => setDraft({ ...draft, providers: { ...draft.providers, [id]: e.target.value } })}>
                    {id === "video" ? <option value="">Chưa chọn</option> : <option value="agy">Antigravity (agy)</option>}
                    {PROVIDERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </Select>
                </div>
              );
            })}
          </div>
          <p className="border-t border-border py-2 text-xs text-muted-foreground">Mặc định dùng agy, trừ video. Khi viết kèm ảnh, agy được đọc tệp ngoài các thư mục nhạy cảm. Hàng đợi dùng lựa chọn Tạo video cho các yêu cầu mới.</p>
          {state?.agyReady === false && <p className="mb-2 text-warning">Để dùng Antigravity, cài CLI rồi chạy <code>agy login</code>.</p>}
          <Alert>Tự động hóa trình duyệt có thể khiến tài khoản AI web bị khóa.</Alert>
          <div className="mt-3 grid items-end gap-3 lg:grid-cols-[auto_1fr_auto]">
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Trình duyệt AI web</h3>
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
