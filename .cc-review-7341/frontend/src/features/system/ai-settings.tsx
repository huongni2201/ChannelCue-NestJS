import { videoProvider } from "@shared/ai-video-provider";
import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";

const PROVIDERS = [["chatgpt", "ChatGPT"], ["gemini", "Gemini"], ["muse", "Muse (Meta)"]] as const;
const DEFAULT_TABS = 4;
const DEFAULT_ACCOUNTS = 4;

function VideoProviderCard() {
  const { state, reload } = useApp();
  const saved = videoProvider(state?.settings);
  const [provider, setProvider] = useState<string>(saved);
  useEffect(() => { setProvider(saved); }, [saved]);
  const count = (state?.accounts ?? []).filter((a) => a.platform === provider).length;
  const save = async () => { try { await api("PATCH", "/api/settings", { aiUse: { video: { provider } } }); toast("Đã lưu thiết lập AI"); await reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <Card>
      <h3 className="mb-1 text-[13px] font-semibold">AI tạo video</h3>
      <p className="text-muted-foreground">Dùng cho Javis, Lab, Agent và tạo video từng cảnh. Hàng đợi video riêng dùng Muse.</p>
      <div className="flex items-end gap-2">
        <Field label="Nhà cung cấp AI" className="flex-1">
          <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">— chưa chọn —</option>
            {PROVIDERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </Field>
        <Button variant="default" onClick={save}>Lưu</Button>
      </div>
      {provider && <p className="mt-2 text-xs text-muted-foreground">{count ? `Có ${count} tài khoản loại này, tự chạy song song và chia đều việc.` : "Chưa có tài khoản loại này (thêm ở Thêm kênh)."}</p>}
    </Card>
  );
}

export function AiSettingsCards() {
  const { state, reload } = useApp();
  const s = state?.settings ?? {};
  const [headless, setHeadless] = useState(true);
  const [browserPath, setBrowserPath] = useState("");
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const [maxAccounts, setMaxAccounts] = useState(String(DEFAULT_ACCOUNTS));
  useEffect(() => {
    setHeadless(s.browserHeadless !== false);
    setBrowserPath(s.browserPath ?? "");
    setMaxAccounts(String(s.aiMaxAccounts ?? DEFAULT_ACCOUNTS));
    setTabs(Object.fromEntries(PROVIDERS.map(([k]) => [k, String(s.aiTabs?.[k] ?? DEFAULT_TABS)])));
  }, [s.browserHeadless, s.browserPath, s.aiMaxAccounts, JSON.stringify(s.aiTabs)]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (body: object, ok: string) => { try { await api("PATCH", "/api/settings", body); toast(ok); await reload(); } catch (e) { toast((e as Error).message); } };

  return (
    <div className="grid gap-3.5 md:grid-cols-2">
      <Alert className="md:col-span-2">Chỉ tạo video cần tài khoản AI web. Tự động hóa trình duyệt có thể khiến tài khoản bị khóa.</Alert>
      <Card>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="m-0 text-[13px] font-semibold">Antigravity (agy)</h3>
          {state?.agyReady !== undefined && <Badge variant={state.agyReady ? "ok" : "warn"}>{state.agyReady ? "Đã cài trên máy" : "Chưa cài"}</Badge>}
        </div>
        <p>Nghiên cứu, viết nội dung, tạo ảnh và thử trang phục đều chạy bằng agy.</p>
        {state?.agyReady === false && <p className="mt-2 text-warning">Cài Antigravity CLI rồi chạy <code>agy login</code>, sau đó tải lại trang.</p>}
        <p className="mt-2 text-muted-foreground">Khi bật viết lại bài đăng nhóm hoặc đăng luân phiên, agy viết lần lượt từng bản. Nhóm có bản lỗi sẽ dùng nội dung gốc.</p>
        <p className="mt-2 text-xs text-muted-foreground">Khi viết kèm ảnh, agy được đọc tệp ngoài các thư mục nhạy cảm.</p>
      </Card>
      <VideoProviderCard />
      <Card>
        <h3 className="mb-1 text-[13px] font-semibold">Trình duyệt tạo video</h3>
        <Checkbox className="mt-2" checked={headless} onChange={(e) => setHeadless(e.target.checked)}>Chạy ẩn (không hiện cửa sổ)</Checkbox>
        <Field label="Đường dẫn Chrome (để trống = tự tìm)"><Input value={browserPath} onChange={(e) => setBrowserPath(e.target.value)} placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe" /></Field>
        <Field label="Số tài khoản cùng loại chạy song song (1–12)"><Input type="number" min={1} max={12} value={maxAccounts} onChange={(e) => setMaxAccounts(e.target.value)} /></Field>
        <div className="mt-3 text-[13px] text-muted-foreground">Số tab chạy song song trên mỗi tài khoản (1–12)</div>
        <div className="grid grid-cols-3 gap-2">
          {PROVIDERS.map(([k, label]) => <Field key={k} label={label} className="mt-1"><Input type="number" min={1} max={12} value={tabs[k] ?? ""} onChange={(e) => setTabs({ ...tabs, [k]: e.target.value })} /></Field>)}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Tổng số việc chạy cùng lúc = số tài khoản × số tab (ví dụ 4 tài khoản × 4 tab = 16). Quá nhiều dễ chạm giới hạn tốc độ hoặc bị chặn.</p>
        <Button className="mt-3" variant="default" onClick={() => patch({ browserHeadless: headless, browserPath, aiMaxAccounts: Number(maxAccounts) || DEFAULT_ACCOUNTS, aiTabs: Object.fromEntries(PROVIDERS.map(([k]) => [k, Number(tabs[k]) || DEFAULT_TABS])) }, "Đã lưu thiết lập trình duyệt")}>Lưu</Button>
      </Card>
    </div>
  );
}
