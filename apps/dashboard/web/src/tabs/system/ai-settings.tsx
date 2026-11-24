import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";

const PROVIDERS = [["chatgpt", "ChatGPT"], ["gemini", "Gemini"], ["muse", "Muse (Meta)"]] as const;
const DEFAULT_TABS = 4;

/** Thiết lập dùng chung cho mọi lượt đăng nhóm có bật "viết lại bằng AI". */
export function AiSettingsCards() {
  const { state, reload } = useApp();
  const s = state?.settings ?? {};
  const [provider, setProvider] = useState("");
  const [accountId, setAccountId] = useState("");
  const [headless, setHeadless] = useState(true);
  const [browserPath, setBrowserPath] = useState("");
  const [tabs, setTabs] = useState<Record<string, string>>({});
  useEffect(() => {
    setProvider(s.aiProvider ?? "");
    setAccountId(s.aiAccountId ?? "");
    setHeadless(s.browserHeadless !== false);
    setBrowserPath(s.browserPath ?? "");
    setTabs(Object.fromEntries(PROVIDERS.map(([k]) => [k, String(s.aiTabs?.[k] ?? DEFAULT_TABS)])));
  }, [s.aiProvider, s.aiAccountId, s.browserHeadless, s.browserPath, JSON.stringify(s.aiTabs)]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (body: object, ok: string) => { try { await api("PATCH", "/api/settings", body); toast(ok); await reload(); } catch (e) { toast((e as Error).message); } };
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === provider);
  const onProvider = (v: string) => { setProvider(v); if (!(state?.accounts ?? []).some((a) => a.id === accountId && a.platform === v)) setAccountId(""); };

  return (
    <div className="grid gap-3.5 md:grid-cols-2">
      <Card>
        <h3 className="mb-1 text-[13.5px] font-semibold">AI viết lại bài đăng nhóm</h3>
        <p className="text-muted-foreground">Trình duyệt ẩn vào web ChatGPT / Gemini / Muse, viết mỗi nhóm một bản khác nhau để Facebook không coi là spam. Bật/tắt ở từng bài đăng.</p>
        <Field label="Nhà cung cấp AI">
          <Select value={provider} onChange={(e) => onProvider(e.target.value)}>
            <option value="">— chưa chọn —</option>
            {PROVIDERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Tài khoản AI">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={!provider}>
            <option value="">{provider ? (accounts.length ? "— chọn tài khoản —" : "Chưa có tài khoản loại này (thêm ở Thêm kênh)") : "Chọn nhà cung cấp trước"}</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </Select>
        </Field>
        {provider === "gemini" && <Alert>Gemini dùng đăng nhập Google: đồng bộ cookie .google.com là đồng bộ cả tài khoản Google. Nên dùng “Đăng nhập trực tiếp” (profile riêng).</Alert>}
        <Alert>Điều khiển web AI bằng tự động hoá thường trái điều khoản của nhà cung cấp; tài khoản AI có thể bị khoá. Mỗi bản viết lại mất khoảng 10–60 giây.</Alert>
        <Button className="mt-3" variant="default" onClick={() => patch({ aiProvider: provider, aiAccountId: accountId }, "Đã lưu thiết lập AI")}>Lưu</Button>
      </Card>
      <Card>
        <h3 className="mb-1 text-[13.5px] font-semibold">Trình duyệt</h3>
        <Checkbox className="mt-2" checked={headless} onChange={(e) => setHeadless(e.target.checked)}>Chạy ẩn (không hiện cửa sổ)</Checkbox>
        <Field label="Đường dẫn Chrome (để trống = tự tìm)"><Input value={browserPath} onChange={(e) => setBrowserPath(e.target.value)} placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe" /></Field>
        <div className="mt-3 text-[13px] text-muted-foreground">Số tab chạy song song khi viết lại (1–12)</div>
        <div className="grid grid-cols-3 gap-2">
          {PROVIDERS.map(([k, label]) => <Field key={k} label={label} className="mt-1"><Input type="number" min={1} max={12} value={tabs[k] ?? ""} onChange={(e) => setTabs({ ...tabs, [k]: e.target.value })} /></Field>)}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Nhiều tab nhanh hơn nhưng 12 tab cùng lúc dễ chạm giới hạn tốc độ hoặc bị chặn. Việc đăng lên nhóm vẫn lần lượt từng nhóm.</p>
        <Button className="mt-3" variant="default" onClick={() => patch({ browserHeadless: headless, browserPath, aiTabs: Object.fromEntries(PROVIDERS.map(([k]) => [k, Number(tabs[k]) || DEFAULT_TABS])) }, "Đã lưu thiết lập trình duyệt")}>Lưu</Button>
      </Card>
    </div>
  );
}
