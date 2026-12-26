import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Checkbox, Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import type { OutreachSettings } from "./types";
import { ConfirmButton } from "@/shared/ui/action-button";

const SEP = "\n\n---\n\n";
const splitTemplates = (raw: string) => (raw.trim() ? raw.split(/\n\s*---\s*\n/).map((x) => x.trim()).filter(Boolean) : []);

/** Limits, auto-send flags and message templates (separated by a `---` line). */
export function OutreachSettingsPanel({ settings: s, onSaved }: { settings: OutreachSettings; onSaved: () => void }) {
  const [hourly, setHourly] = useState(s.hourly);
  const [daily, setDaily] = useState(s.daily);
  const [perRun, setPerRun] = useState(s.perRun);
  const [autoSend, setAutoSend] = useState(s.autoSend);
  const [requirePhone, setRequirePhone] = useState(s.requirePhone);
  const [useAi, setUseAi] = useState(s.useAi);
  // Chỉ mẫu người dùng tự viết; gửi lại mẫu mặc định sẽ biến chúng thành mẫu riêng, mất lọc theo ý định.
  const [templates, setTemplates] = useState([s.templateOverride ?? "", ...(s.customTemplates ?? [])].filter(Boolean).join(SEP));
  const [preview, setPreview] = useState<{ lines?: string[]; error?: string; busy?: boolean }>({});

  const patch = async (body: object, ok: string) => {
    try { await api("PATCH", "/api/outreach/settings", body); toast(ok); onSaved(); } catch (e) { toast(`Lưu lỗi: ${(e as Error).message}`); }
  };
  const save = () => {
    const parts = splitTemplates(templates);
    return patch({
      hourly: hourly || s.hourly, daily: daily || s.daily, perRun: perRun || s.perRun, autoSend, requirePhone, useAi,
      customTemplates: parts.length > 1 ? parts.slice(1) : [], templateOverride: parts[0] ?? "",
    }, "Đã lưu cấu hình");
  };
  const showPreview = async () => {
    setPreview({ busy: true });
    try {
      const lead = (await api<object[]>("GET", "/api/leads").catch(() => []))[0] ?? {};
      const r = await api<{ variants?: string[] }>("POST", "/api/outreach/preview", { template: splitTemplates(templates)[0] ?? "", lead, n: 3 });
      setPreview({ lines: r.variants ?? [] });
    } catch (e) { setPreview({ error: (e as Error).message }); }
  };
  const lbl = "grid gap-1 text-[13px] font-semibold";
  return (
    <details className="rounded-xl border bg-card p-4 shadow-sm">
      <summary className="cursor-pointer"><b>Cấu hình nhắn tin</b> <span className="text-muted-foreground">— hạn mức, mẫu tin, tự động gửi</span></summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className={lbl}>Hạn mức mỗi giờ <Input type="number" min={1} max={200} value={hourly} onChange={(e) => setHourly(Number(e.target.value))} /></label>
        <label className={lbl}>Hạn mức mỗi ngày <Input type="number" min={1} max={500} value={daily} onChange={(e) => setDaily(Number(e.target.value))} /></label>
        <label className={lbl}>Số tin mỗi lượt <Input type="number" min={1} max={100} value={perRun} onChange={(e) => setPerRun(Number(e.target.value))} /></label>
      </div>
      <div className="mt-3 grid gap-1.5">
        <Checkbox checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)}>Tự động gửi (không cần duyệt tay) <span className="text-muted-foreground">— chỉ bật khi đã thử kỹ</span></Checkbox>
        <Checkbox checked={requirePhone} onChange={(e) => setRequirePhone(e.target.checked)}>Chỉ soạn cho lead có số điện thoại</Checkbox>
        <Checkbox checked={useAi} onChange={(e) => setUseAi(e.target.checked)}>Dùng AI soạn tin <span className="text-muted-foreground">— nếu lỗi sẽ tự quay về mẫu</span></Checkbox>
      </div>
      <label className={`${lbl} mt-3`}>Mẫu tin
        <span className="font-normal text-muted-foreground">— cú pháp: <code>{"{a|b}"}</code> chọn ngẫu nhiên · <code>{"{{author}}"}</code> tên khách · <code>{"{{phone}}"}</code> · <code>{"{{group}}"}</code> · <code>{"{{snippet}}"}</code> · <code>{"{{keyword}}"}</code> · <code>{"{#if phone}…{/if}"}</code> chỉ chèn khi có</span>
        <Textarea rows={12} placeholder="Đang dùng mẫu mặc định (chọn theo ý định của bài). Viết ở đây nếu muốn dùng mẫu riêng." className="font-mono font-normal" value={templates} onChange={(e) => setTemplates(e.target.value)} />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="default" onClick={save}>Lưu mẫu & cấu hình</Button>
        <ConfirmButton label="Khôi phục mẫu mặc định" armedLabel="Bấm lần nữa để xoá mẫu tự viết" onConfirm={() => { setTemplates(""); void patch({ templateOverride: "", customTemplates: [] }, "Đã khôi phục mẫu mặc định"); }} />
        <Button onClick={showPreview}>Xem thử 3 câu</Button>
        <span className="ml-auto text-muted-foreground">Mẫu tách nhau bằng dòng <code>---</code>. Để trống = dùng mẫu mặc định.</span>
      </div>
      <div className="mt-2 grid gap-1.5">
        {preview.busy && "Đang soạn thử…"}
        {preview.error && <span className="text-destructive">{preview.error}</span>}
        {preview.lines?.map((v, i) => <div key={i} className="whitespace-pre-wrap rounded-lg bg-muted p-2.5">{v}</div>)}
        {preview.lines?.length === 0 && <span className="text-muted-foreground">Không tạo được câu nào — kiểm tra lại mẫu.</span>}
      </div>
    </details>
  );
}
