import { useCallback, useState, type FormEvent } from "react";
import type { CaptureLevel, InspectorSettings } from "@shared/ai-inspector";
import { ConfirmButton } from "@/shared/ui/action-button";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Switch } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { inspectorApi, type SettingsInfo } from "./api";
import { fmtBytes, fmtNumber } from "./format";
import { Failure, Remote } from "./parts";

const LEVELS: [CaptureLevel, string, string][] = [
  ["off", "OFF — không thu thập", "Không ghi gì về các lượt AI."],
  ["metadata", "METADATA — chỉ số liệu (mặc định)", "Ghi model, thời gian, token, nguồn và độ dài từng đoạn prompt. Không lưu nội dung tin nhắn hay prompt."],
  ["redacted", "REDACTED — lưu nội dung đã che", "Lưu thêm prompt, request và phản hồi sau khi che khoá, mật khẩu, số điện thoại, email, địa chỉ, số tài khoản. Dùng khi cần gỡ lỗi."],
];
type NumberKey = "retentionDays" | "maxPayloadKB" | "maxTraceKB" | "maxTotalMB" | "cleanupMinutes" | "tokenBudget" | "externalStaleMinutes";
// Giới hạn khớp kiểm tra ở máy chủ; trình duyệt chặn trước khi gửi.
const NUMBERS: [NumberKey, string, number, number][] = [
  ["retentionDays", "Giữ trace (ngày)", 1, 365], ["cleanupMinutes", "Chu kỳ dọn (phút)", 1, 1440],
  ["maxPayloadKB", "Tối đa mỗi payload (KB)", 1, 1024], ["maxTraceKB", "Tối đa mỗi trace (KB)", 8, 8192],
  ["maxTotalMB", "Tổng dung lượng tối đa (MB)", 1, 4096], ["tokenBudget", "Cảnh báo khi một lần gọi quá số token (0 = không đặt)", 0, 10_000_000],
  ["externalStaleMinutes", "Cảnh báo dữ liệu đồng bộ cũ hơn (phút, 0 = không kiểm)", 0, 525_600],
];
const DAY_MS = 86_400_000;

function SettingsForm({ info, reload }: { info: SettingsInfo; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState<InspectorSettings>(info.settings);
  const [sample, setSample] = useState(String(Math.round(info.settings.sampleRate * 100)));
  const [numbers, setNumbers] = useState(() => Object.fromEntries(NUMBERS.map(([key]) => [key, String(info.settings[key] ?? 0)])) as Record<NumberKey, string>);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [days, setDays] = useState("7");

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const parsed = Object.fromEntries(NUMBERS.map(([key]) => [key, Number(numbers[key])])) as Record<NumberKey, number>;
      await inspectorApi.saveSettings({ ...draft, ...parsed, sampleRate: Number(sample) / 100 });
      toast("Đã lưu cài đặt Inspector");
      await reload();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };
  const used = info.storageBytes / (info.settings.maxTotalMB * 1024 * 1024);

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <Card>
        <form onSubmit={(e) => void save(e)}>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold">Mức thu thập</legend>
            <div className="flex flex-col gap-2">
              {LEVELS.map(([value, title, help]) => (
                <label key={value} className="flex cursor-pointer gap-2.5 rounded-lg border px-3 py-2 has-checked:border-primary has-checked:bg-primary-soft">
                  <input type="radio" name="captureLevel" className="mt-1 size-4 flex-none accent-primary" checked={draft.captureLevel === value} onChange={() => setDraft({ ...draft, captureLevel: value })} />
                  <span><b className="block text-[13px]">{title}</b><span className="text-[12.5px] text-muted-foreground">{help}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {NUMBERS.map(([key, label, min, max]) => (
              <Field key={key} label={label}><Input type="number" required min={min} max={max} step={1} value={numbers[key]} onChange={(e) => setNumbers({ ...numbers, [key]: e.target.value })} /></Field>
            ))}
            <Field label="Tỷ lệ lượt được ghi (%)"><Input type="number" required min={0} max={100} step={1} value={sample} onChange={(e) => setSample(e.target.value)} /></Field>
          </div>
          <Switch className="mt-4" checked={draft.liveTestEnabled} onChange={(liveTestEnabled) => setDraft({ ...draft, liveTestEnabled })}>Cho phép chạy AI thật khi thử nghiệm</Switch>
          {draft.liveTestEnabled && <Alert>Chạy thử bằng AI thật <b>có thể tốn phí</b> và gửi nội dung thử tới nhà cung cấp. Mỗi lần chạy vẫn phải xác nhận riêng.</Alert>}
          {error && <Failure message={error} />}
          <div className="mt-3"><Button type="submit" variant="default" disabled={saving}>{saving ? "Đang lưu…" : "Lưu cài đặt"}</Button></div>
        </form>
      </Card>
      <Card>
        <h2 className="text-[13px] font-semibold">Dung lượng trace</h2>
        <p className="mt-1 text-[13px]">{fmtBytes(info.storageBytes)} / {fmtNumber(info.settings.maxTotalMB)} MB · {fmtNumber(info.traceCount)} trace</p>
        <meter className="mt-1.5 h-3 w-full" aria-label="Dung lượng đã dùng" min={0} max={1} high={0.85} value={Math.min(1, used)} />
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Xoá trace cũ hơn (ngày, 0 = tất cả)" className="mt-0"><Input type="number" min={0} step={1} className="w-40" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          <ConfirmButton variant="destructive" label="Xoá trace cũ" armedLabel="Bấm lần nữa: xoá vĩnh viễn" disabled={days.trim() === "" || !(Number(days) >= 0)}
            onConfirm={async () => {
              const { deleted } = await inspectorApi.deleteBefore(Date.now() - Number(days) * DAY_MS);
              toast(`Đã xoá ${deleted} trace`);
              await reload();
            }} />
        </div>
        <p className="mt-1.5 text-[12px] text-muted-foreground">Chỉ xoá trace của Inspector, không đụng tin nhắn trong hội thoại.</p>
      </Card>
    </div>
  );
}

export function InspectorSettingsPage() {
  const load = useCallback((signal: AbortSignal) => inspectorApi.settings(signal), []);
  return <Remote load={load}>{(info, reload) => <SettingsForm info={info} reload={reload} />}</Remote>;
}
