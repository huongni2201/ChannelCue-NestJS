import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";

const PROVIDERS = [["chatgpt", "ChatGPT"], ["gemini", "Gemini"], ["muse", "Muse (Meta)"]] as const;
/** agy chạy CLI trên máy: chỉ cho các việc này (khớp providerAllowed ở backend), không có tài khoản hay số tab. */
const AGY_PURPOSES = new Set<string>(["research", "write", "media", "tryon"]);
const DEFAULT_TABS = 4;
const DEFAULT_ACCOUNTS = 4;

const PURPOSES = [
  ["research", "AI nghiên cứu (Video Studio)", "Nghiên cứu thị trường, lập báo cáo và kịch bản ở Video Studio."],
  ["write", "AI viết bài (Javis)", "Viết content theo chủ đề ở Javis › Viết bài."],
  ["media", "AI tạo ảnh", "Tạo ảnh ở Javis › Tạo ảnh / video và ảnh AI (storyboard 3×3 / 4×4, ảnh phân cảnh) ở Video Studio."],
  ["video", "AI tạo video", "Tạo video AI (5–10s/scene) ở Video Studio và video ở Javis › Tạo ảnh / video."],
  ["tryon", "AI thay đổi trang phục", "Ghép trang phục từ ảnh tham chiếu lên người mẫu ở mục Thay đổi trang phục (mặc định dùng chung AI tạo ảnh nếu chưa chọn riêng)."],
  ["rewrite", "AI viết lại bài đăng nhóm", "Viết mỗi nhóm một bản khác nhau khi đăng nhóm."],
] as const;
/** Mỗi việc dùng AI chỉ chọn nhà cung cấp; các tài khoản cùng loại tự chạy song song, cân bằng tải. */
function PurposeCard({ id, title, hint }: { id: string; title: string; hint: string }) {
  const { state, reload } = useApp();
  const s = state?.settings ?? {};
  const media: string | undefined = s.aiUse?.media?.provider;
  const inherited = id === "tryon" || (id === "video" && media !== "agy") ? media : undefined;
  const saved: string = s.aiUse?.[id]?.provider ?? inherited ?? s.aiProvider ?? "";
  const [provider, setProvider] = useState(saved);
  useEffect(() => { setProvider(saved); }, [saved]);
  const count = (state?.accounts ?? []).filter((a) => a.platform === provider).length;
  const save = async () => { try { await api("PATCH", "/api/settings", { aiUse: { [id]: { provider } } }); toast("Đã lưu thiết lập AI"); await reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <Card>
      <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
      <p className="text-muted-foreground">{hint}</p>
      <div className="flex items-end gap-2">
        <Field label="Nhà cung cấp AI" className="flex-1">
          <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">— chưa chọn —</option>
            {PROVIDERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            {AGY_PURPOSES.has(id) && <option value="agy">Antigravity (agy)</option>}
          </Select>
        </Field>
        <Button variant="default" onClick={save}>Lưu</Button>
      </div>
      {provider === "agy" && <p className="mt-2 text-xs text-muted-foreground">Dùng lần đăng nhập agy trên máy. Khi viết kèm ảnh, agy được đọc tệp ngoài các thư mục nhạy cảm.</p>}
      {provider && provider !== "agy" && <p className="mt-2 text-xs text-muted-foreground">{count ? `Có ${count} tài khoản loại này, tự chạy song song và chia đều việc.` : "Chưa có tài khoản loại này (thêm ở Thêm kênh)."}</p>}
    </Card>
  );
}

/** Thiết lập AI trình duyệt: mỗi việc một thẻ riêng, dùng chung phần cấu hình trình duyệt. */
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
      <Alert className="md:col-span-2">Điều khiển web AI bằng tự động hoá thường trái điều khoản của nhà cung cấp; tài khoản AI có thể bị khoá. Không cần khoá API. Mỗi bản viết lại mất khoảng 10–60 giây.</Alert>
      {PURPOSES.map(([id, title, hint]) => <PurposeCard key={id} id={id} title={title} hint={hint} />)}
      <Card>
        <h3 className="mb-1 text-[13px] font-semibold">Trình duyệt</h3>
        <Checkbox className="mt-2" checked={headless} onChange={(e) => setHeadless(e.target.checked)}>Chạy ẩn (không hiện cửa sổ)</Checkbox>
        <Field label="Đường dẫn Chrome (để trống = tự tìm)"><Input value={browserPath} onChange={(e) => setBrowserPath(e.target.value)} placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe" /></Field>
        <Field label="Số tài khoản cùng loại chạy song song (1–12)"><Input type="number" min={1} max={12} value={maxAccounts} onChange={(e) => setMaxAccounts(e.target.value)} /></Field>
        <div className="mt-3 text-[13px] text-muted-foreground">Số tab chạy song song trên mỗi tài khoản (1–12)</div>
        <div className="grid grid-cols-3 gap-2">
          {PROVIDERS.map(([k, label]) => <Field key={k} label={label} className="mt-1"><Input type="number" min={1} max={12} value={tabs[k] ?? ""} onChange={(e) => setTabs({ ...tabs, [k]: e.target.value })} /></Field>)}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Tổng số việc chạy cùng lúc = số tài khoản × số tab (ví dụ 4 tài khoản × 4 tab = 16). Quá nhiều dễ chạm giới hạn tốc độ hoặc bị chặn. Việc đăng lên nhóm vẫn lần lượt từng nhóm.</p>
        <Button className="mt-3" variant="default" onClick={() => patch({ browserHeadless: headless, browserPath, aiMaxAccounts: Number(maxAccounts) || DEFAULT_ACCOUNTS, aiTabs: Object.fromEntries(PROVIDERS.map(([k]) => [k, Number(tabs[k]) || DEFAULT_TABS])) }, "Đã lưu thiết lập trình duyệt")}>Lưu</Button>
      </Card>
    </div>
  );
}
