import { useCallback, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Button } from "@/shared/ui/button";
import { Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

interface Recording { recording: boolean; records: { index: number; method: string; path: string; status: number }[] }

/** Ghi request: mở cửa sổ của một tài khoản, bạn thao tác tay, chọn request muốn lưu thành op. */
export function Recorder() {
  const { state, reload: reloadApp } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => ["facebook", "tiktok", "zalo"].includes(a.platform));
  const [picked, setPicked] = useState("");
  const accountId = picked || accounts[0]?.id || "";
  const [checked, setChecked] = useState<number[]>([]);
  const read = useCallback((signal: AbortSignal) => get<Recording>("/api/browser/recorder", signal), []);
  const { data, reload } = useRemote(read, 3000);

  const call = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast(ok); } catch (e) { toast((e as Error).message); }
    await reload();
  };
  const save = () => call(async () => {
    await api("POST", "/api/browser/recorder/save", { indexes: checked });
    setChecked([]);
    await reloadApp();
  }, "Đã lưu op");
  const records = data?.records ?? [];

  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Ghi request mới{data?.recording ? " — đang ghi" : ""}</summary>
      <p className="text-[13px] text-muted-foreground">App mở cửa sổ trình duyệt của tài khoản đã chọn. Bạn làm thao tác bằng tay, rồi chọn request tương ứng để lưu thành tính năng. Tự dừng sau 15 phút.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" aria-label="Tài khoản để ghi" value={accountId} disabled={data?.recording} onChange={(e) => setPicked(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select>
        {data?.recording
          ? <Button size="sm" variant="destructive" onClick={() => call(() => api("DELETE", "/api/browser/recorder"), "Đã dừng ghi")}>Dừng ghi</Button>
          : <Button size="sm" variant="default" disabled={!accountId} onClick={() => { setChecked([]); void call(() => api("POST", "/api/browser/recorder", { accountId }), "Đã mở cửa sổ, hãy thao tác"); }}>Bắt đầu ghi</Button>}
        <Button size="sm" disabled={!checked.length} onClick={save}>Lưu {checked.length} request đã chọn</Button>
      </div>
      {records.length > 0 && (
        <ul className="mt-2 max-h-72 overflow-auto font-mono text-xs">
          {[...records].reverse().map((r) => (
            <li key={r.index}>
              <label className="flex items-center gap-2 py-0.5">
                <input type="checkbox" className="accent-primary" checked={checked.includes(r.index)} onChange={(e) => setChecked(e.target.checked ? [...checked, r.index] : checked.filter((i) => i !== r.index))} />
                <span>{r.status}</span><b>{r.method}</b><span className="break-all">{r.path}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
