import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import type { Operation } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";
import { selectedPlatform, shortPlatform } from "@/dashboard/accounts";
import { Recorder } from "./recorder";

interface RunRecord { ok: boolean; status?: string | number; error?: string; statusText?: string; durationMs?: number; id?: string; request?: unknown; response?: { body?: string } }
const toBase64 = (file: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = no; r.readAsDataURL(file); });

/** Browse every recorded operation per platform and run one by hand. */
export function OpsTab() {
  const { state, packs } = useApp();
  const platforms = state?.platforms ?? [];
  const chosen = selectedPlatform.use();
  const platform = chosen || platforms[0]?.platform || "";
  const [filter, setFilter] = useState("");
  const [opId, setOpId] = useState("");
  useEffect(() => setOpId(""), [platform]);

  const pack = packs[platform];
  const q = filter.toLowerCase();
  const ops = (pack?.ops ?? []).filter((o) => !q || o.label?.toLowerCase().includes(q) || o.id.toLowerCase().includes(q) || (o.category || "").toLowerCase().includes(q));
  const byCategory = new Map<string, Operation[]>();
  for (const op of ops) byCategory.set(op.category || "Khác", [...(byCategory.get(op.category || "Khác") ?? []), op]);
  const op = pack?.ops.find((o) => o.id === opId);

  return (
    <div className="grid gap-3.5">
      <Card className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" aria-label="Nền tảng" value={platform} onChange={(e) => selectedPlatform.set(e.target.value)}>{platforms.map((p) => <option key={p.platform} value={p.platform}>{p.label}</option>)}</Select>
        <Input type="search" aria-label="Tìm tính năng" className="min-w-[180px] flex-1" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Tìm tính năng…" />
        <span className="text-xs text-muted-foreground">{ops.length} tính năng</span>
      </Card>
      <Recorder />
      <div className="grid gap-3.5 lg:grid-cols-[340px_1fr]">
        <Card className="max-h-[calc(100vh-280px)] overflow-auto p-2">
          {!pack && <div className="py-6 text-center text-muted-foreground">Chưa có platform</div>}
          {pack && !byCategory.size && <div className="py-6 text-center text-muted-foreground">Không có tính năng nào khớp</div>}
          {[...byCategory].map(([category, items]) => (
            <div key={category}>
              <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{category}</div>
              {items.map((o) => (
                <button key={o.id} onClick={() => setOpId(o.id)} className={cn("block w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted", o.id === opId && "bg-primary-soft")}>
                  <div className="font-medium">{o.label || o.id}</div>
                  <div className="font-mono text-xs text-muted-foreground wrap-anywhere">{o.id}{o.referenceOnly ? <> · <Badge>tham khảo</Badge></> : o.captureNeeded ? <> · <Badge variant="warn">cần capture</Badge></> : null}</div>
                </button>
              ))}
            </div>
          ))}
        </Card>
        <Card>{op ? <OpDetail key={`${platform}/${op.id}`} platform={platform} op={op} /> : <div className="py-10 text-center text-muted-foreground">Chọn một tính năng bên trái để chạy</div>}</Card>
      </div>
    </div>
  );
}

function OpDetail({ platform, op }: { platform: string; op: Operation }) {
  const { state, reload } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === platform);
  const [chosen, setAccountId] = useState(accounts[0]?.id ?? "");
  const accountId = accounts.some((a) => a.id === chosen) ? chosen : accounts[0]?.id ?? ""; // tài khoản vừa xoá thì lấy cái còn lại
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((op.params ?? []).map((p) => [p.name, String(p.default ?? "")])));
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [browserMode, setBrowserMode] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RunRecord | null>(null);

  const run = async () => {
    if (!accountId) return toast("Chưa chọn tài khoản");
    const params: Record<string, unknown> = {};
    for (const p of op.params ?? []) {
      const file = files[p.name];
      if (p.type === "file" && file) params[p.name] = { filename: file.name, contentType: file.type, base64: await toBase64(file) };
      else if (values[p.name] !== "" && p.type !== "file") params[p.name] = values[p.name];
    }
    setRunning(true); setError("");
    try {
      const rec = await api<RunRecord>("POST", "/api/run", { accountId, opId: op.id, params, mode: browserMode ? "browser" : "server" });
      setResult(rec);
      toast(rec.ok ? "Chạy thành công" : `Thất bại: ${rec.error || rec.statusText}`);
      await reload();
    } catch (e) { setError((e as Error).message); toast((e as Error).message); }
    setRunning(false);
  };

  const label = op.referenceOnly ? "chỉ tham khảo" : op.captureNeeded ? "cần capture" : "sẵn sàng";
  return (
    <div>
      <div className="flex items-start gap-3">
        <div><h2 className="m-0 text-base font-semibold">{op.label || op.id}</h2><div className="font-mono text-xs text-muted-foreground wrap-anywhere">{platform}/{op.id} · {op.method}</div></div>
        <Badge variant={op.referenceOnly ? "default" : op.captureNeeded ? "warn" : "info"} className="ml-auto">{label}</Badge>
      </div>
      {op.referenceOnly && <Alert>Op này được ghi lại từ SDK nhưng không chạy trực tiếp từ server: {op.referenceReason || "cần ngữ cảnh trình duyệt"}. Dùng làm tài liệu đặc tả hoặc chạy thủ công trong DevTools.</Alert>}
      {op.notes && <Alert variant={op.captureNeeded ? "warning" : undefined}>{op.notes}</Alert>}
      <Field label="Tài khoản">
        <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select>
        {!accounts.length && <div className="mt-1 text-xs text-muted-foreground">Chưa có tài khoản {shortPlatform(platform, state?.platforms)}. Thêm ở tab Tài khoản trước.</div>}
      </Field>
      {(op.params ?? []).map((p) => {
        const label = <>{p.label || p.name}{p.required && <> <Badge variant="error">bắt buộc</Badge></>}</>;
        return (
          <Field key={p.name} label={label}>
            {p.type === "json" || p.type === "textarea" ? <Textarea value={values[p.name]} placeholder={p.example || ""} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })} />
              : p.type === "file" ? <input type="file" onChange={(e) => setFiles({ ...files, [p.name]: e.target.files?.[0] })} />
              : <Input type={p.type === "number" ? "number" : "text"} value={values[p.name]} placeholder={p.example || ""} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })} />}
          </Field>
        );
      })}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="default" disabled={running || op.referenceOnly || !accounts.length} onClick={run}>▶ Chạy</Button>
        <label title="Gửi request từ trang đã đăng nhập trong hồ sơ của tài khoản — dùng khi nền tảng chặn request từ server" className="flex items-center gap-1.5"><input type="checkbox" className="accent-primary" checked={browserMode} onChange={(e) => setBrowserMode(e.target.checked)} /> Chạy trong trình duyệt của app</label>
        <span className="font-mono text-xs text-muted-foreground wrap-anywhere">{running ? "đang chạy…" : error}</span>
      </div>
      {result && <RunResult rec={result} />}
    </div>
  );
}

function RunResult({ rec }: { rec: RunRecord }) {
  const body = rec.response?.body ?? rec.error ?? "";
  let pretty = body;
  try { pretty = JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep raw */ }
  const pre = "max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-2.5 font-mono text-xs";
  return (
    <div className="mt-3">
      <Alert variant={rec.ok ? undefined : "error"}>{rec.ok ? "✔" : "✖"} {rec.status || rec.error || ""} · {rec.durationMs}ms · run {rec.id}</Alert>
      <div className="grid gap-3 md:grid-cols-2">
        <div><h3 className="mb-1 text-sm font-semibold">Request</h3><pre className={pre}>{JSON.stringify(rec.request || {}, null, 2)}</pre></div>
        <div><h3 className="mb-1 text-sm font-semibold">Response</h3><pre className={pre}>{pretty}</pre></div>
      </div>
    </div>
  );
}
