import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import type { Job } from "@/dashboard/types";
import { accountDialog, isoDateTime, selectedPlatform } from "@/dashboard/accounts";

export function JobsTab() {
  const { state, reload } = useApp();
  const jobs = state?.jobs ?? [];
  const [running, setRunning] = useState<string | null>(null);

  const run = async (j: Job) => {
    setRunning(j.id);
    try {
      const r = await api<{ ok?: number; total?: number; fail?: number }>("POST", `/api/jobs/${j.id}/run`);
      toast(`Job xong: ${r.ok ?? 0}/${r.total ?? 0} OK`);
    } catch (e) { toast((e as Error).message); }
    setRunning(null);
    await reload();
  };
  const remove = async (j: Job) => {
    if (!confirm("Xoá job này?")) return;
    try { await api("DELETE", `/api/jobs/${j.id}`); toast("Đã xoá job"); } catch (e) { toast((e as Error).message); }
    await reload();
  };

  return (
    <div className="grid gap-3.5">
      <Card className="flex items-center gap-3">
        <Button variant="default" onClick={() => accountDialog.set({ kind: "job" })}>＋ Tạo job</Button>
        <Badge>{jobs.length} job</Badge>
        <span className="ml-auto font-mono text-xs text-muted-foreground">chạy tuần tự, có delay giữa các lần</span>
      </Card>
      <Card className="overflow-auto p-0">
        {jobs.length ? (
          <Table>
            <thead><tr><Th>Tên</Th><Th>Op</Th><Th>Accounts</Th><Th>Lần cuối</Th><Th>Lịch</Th><Th>Trạng thái</Th><Th /></tr></thead>
            <tbody>{jobs.map((j) => (
              <tr key={j.id}>
                <Td><b>{j.name}</b><div className="font-mono text-xs text-muted-foreground">{j.id}</div></Td>
                <Td className="font-mono">{j.platform}/{j.opId}</Td>
                <Td className="font-mono">{j.accountIds.length}</Td>
                <Td className="font-mono text-muted-foreground">{j.lastRunAt ? isoDateTime(j.lastRunAt) : "—"}{j.lastResult && <div>{j.lastResult.ok}/{j.lastResult.total} OK</div>}</Td>
                <Td className="font-mono">{j.schedule?.type === "interval" ? `mỗi ${j.schedule.everySec}s` : "thủ công"}</Td>
                <Td>{j.running ? <Badge variant="warn">đang chạy</Badge> : <Badge variant={j.lastResult?.fail ? "error" : "ok"}>{j.lastResult ? (j.lastResult.fail ? "có lỗi" : "ổn") : "chưa chạy"}</Badge>}</Td>
                <Td className="whitespace-nowrap"><Button size="sm" variant="default" disabled={running === j.id} onClick={() => run(j)}>{running === j.id ? "…" : "▶ Chạy"}</Button> <Button size="sm" className="text-destructive" onClick={() => remove(j)}>Xoá</Button></Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">Chưa có job. Bấm “Tạo job” để chạy hàng loạt / hẹn giờ.</div>}
      </Card>
    </div>
  );
}

export function JobDialog({ onClose }: { onClose: () => void }) {
  const { state, packs, reload } = useApp();
  const platforms = state?.platforms ?? [];
  const [platform, setPlatform] = useState(selectedPlatform.get() || platforms[0]?.platform || "");
  const [name, setName] = useState("");
  const [opId, setOpId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [params, setParams] = useState("[{}]");
  const [schedule, setSchedule] = useState("manual");
  const [everySec, setEverySec] = useState("600");

  const ops = packs[platform]?.ops ?? [];
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === platform);
  const save = async () => {
    try {
      const paramSets = JSON.parse(params || "[{}]");
      await api("POST", "/api/jobs", {
        name: name.trim(), platform, opId: opId || ops[0]?.id, accountIds: picked, paramSets,
        schedule: schedule === "interval" ? { type: "interval", everySec: Number(everySec) } : { type: "manual" },
      });
      toast("Đã tạo job"); onClose(); await reload();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <div>
      <div className="mb-1 flex items-center"><h2 className="m-0 text-base font-semibold">Tạo job</h2><Button size="sm" variant="ghost" className="ml-auto" aria-label="Đóng" onClick={onClose}>✕</Button></div>
      <Field label="Nền tảng"><Select value={platform} onChange={(e) => { setPlatform(e.target.value); setOpId(""); setPicked([]); }}>{platforms.map((p) => <option key={p.platform} value={p.platform}>{p.label}</option>)}</Select></Field>
      <Field label="Tên job"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="vd: Đăng 10 bài vào group" /></Field>
      <Field label="Tính năng"><Select value={opId || ops[0]?.id || ""} onChange={(e) => setOpId(e.target.value)}>{ops.map((o) => <option key={o.id} value={o.id}>{o.label || o.id}</option>)}</Select></Field>
      <Field label="Tài khoản (chọn nhiều)"><Select multiple size={5} value={picked} onChange={(e) => setPicked([...e.target.selectedOptions].map((o) => o.value))}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select></Field>
      <Field label="Params (JSON array — mỗi phần tử là 1 bộ nội dung)"><Textarea value={params} onChange={(e) => setParams(e.target.value)} placeholder='[{"message":"hello"},{"message":"hi"}]' /></Field>
      <Field label="Lịch"><Select value={schedule} onChange={(e) => setSchedule(e.target.value)}><option value="manual">Thủ công</option><option value="interval">Lặp lại mỗi N giây</option></Select></Field>
      {schedule === "interval" && <Field label="Chu kỳ (giây, tối thiểu 30)"><Input type="number" min={30} value={everySec} onChange={(e) => setEverySec(e.target.value)} /></Field>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Huỷ</Button><Button variant="default" onClick={save}>Tạo</Button></div>
    </div>
  );
}
