import { useCallback, useEffect, useState, useRef } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { createStore } from "@/shared/lib/store";
import { attempt, time } from "./brain-data";
import { useArmed } from "@/shared/ui/action-button";
import { LoadFailed } from "@/shared/ui/load-failed";

const DEFAULT_TEMPLATE = "Chào {ten}, hôm trước mình có hỏi về \"{tin_cu}\". Bên em vẫn giữ thông tin cho mình, mình cần tư vấn thêm thì nhắn em nhé!";
const REFRESH_MS = 30_000;
interface Customer { key: string; name: string; account: string; platform: string; kind: string; lastText: string; idleDays: number; lastRemarketAt?: string; maybeSentAt?: string | null }
interface Run { id: string; at: string; status: string; sent: number; total: number; failed: number; note?: string; pending?: string[]; template: string; useAi: boolean; log: { ok: boolean; name: string; error?: string }[] }

// Selection survives switching tabs.
const selection = createStore<string[]>([]);

export function RemarketingTab() {
  const selected = selection.use();
  const [filter, setFilter] = useState({ days: "0", platform: "" });
  const [applied, setApplied] = useState(filter);

  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [useAi, setUseAi] = useState(false);
  const [preview, setPreview] = useState<{ name: string; text: string }[]>([]);
  const [armed, setArmed] = useArmed(); // sending needs a second click

  const readAudience = useCallback((signal: AbortSignal) => get<Customer[]>("/api/remarketing/audience?" + new URLSearchParams(applied), signal), [applied]);
  const readRuns = useCallback((signal: AbortSignal) => get<Run[]>("/api/remarketing/runs", signal), []);
  const { data: audience, error, reload: reloadAudience } = useRemote(readAudience, REFRESH_MS);
  const { data: runs = [], reload: reloadRuns } = useRemote(readRuns, REFRESH_MS);
  const load = () => Promise.all([reloadAudience(), reloadRuns()]);
  useEffect(() => { if (audience) selection.set(s => s.filter(k => audience.some(c => c.key === k))); }, [audience]);
  useEffect(() => { if (error) toast(error); }, [error]);
  useEffect(() => setArmed(false), [selected.length]);

  const toggle = (key: string) => selection.set((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));
  const body = { keys: selected, template, useAi };
  const needSelection = () => { if (!selected.length) { toast("Chọn ít nhất 1 khách"); return false; } return true; };

  const doPreview = async () => { if (needSelection()) await attempt(async () => setPreview(await api("POST", "/api/remarketing/preview", body))); };
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const start = async (payload: { keys: string[]; template: string; useAi: boolean }) => {
    if (sending.current) return false;
    const unsure = audience?.filter((c) => c.maybeSentAt && payload.keys.includes(c.key)) ?? [];
    const names = unsure.slice(0, 3).map((c) => c.name).join(", ") + (unsure.length > 3 ? "…" : "");
    if (unsure.length && !confirm(`${unsure.length} khách có thể đã nhận tin lượt trước (${names}). Đã kiểm tra đoạn chat và vẫn muốn gửi lại?`)) return false;
    sending.current = true; setBusy(true);
    try {
      const ok = await attempt(() => api("POST", "/api/remarketing/runs", { ...payload, confirmed: unsure.length > 0 }));
      if (ok) { toast("Đã bắt đầu gửi"); await load(); }
      return !!ok;
    } finally { sending.current = false; setBusy(false); }
  };
  const send = async () => {
    if (!needSelection()) return;
    if (!armed) return setArmed(true);
    setArmed(false);
    if (await start(body)) selection.set([]);
  };

  if (!audience) return error ? <LoadFailed error={error} retry={reloadAudience} /> : null;
  return (
    <div className="grid gap-3.5">
      <p className="text-muted-foreground">Nhắn lại khách đã từng nhắn tin hoặc bình luận. Gửi lần lượt, cách nhau khoảng 45 giây, tối đa 50 khách mỗi lượt, tính vào giới hạn bình luận/ngày.</p>
      <Card className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">Im lặng ít nhất <Input className="w-[70px]" type="number" min={0} value={filter.days} onChange={(e) => setFilter({ ...filter, days: e.target.value })} /> ngày</label>
        <Select className="w-auto" aria-label="Nền tảng" value={filter.platform} onChange={(e) => setFilter({ ...filter, platform: e.target.value })}><option value="">Mọi nền tảng</option><option value="zalo">Zalo</option><option value="facebook">Facebook</option></Select>
        <Button size="sm" onClick={() => setApplied(filter)}>Lọc</Button>
      </Card>
      <Card>
        <h3 className="mb-2 text-sm font-semibold">Khách ({audience.length}) · đã chọn <span>{selected.length}</span></h3>
        <Table className="min-w-[680px]">
          <thead><tr>
            <Th><input type="checkbox" aria-label="Chọn tất cả khách" className="accent-primary" checked={!!audience.length && selected.length === audience.length} onChange={(e) => selection.set(e.target.checked ? audience.map((c) => c.key) : [])} /></Th>
            <Th>Khách</Th><Th>Nền tảng</Th><Th>Tin cuối</Th><Th>Im lặng</Th><Th>Đã nhắn lại</Th>
          </tr></thead>
          <tbody>
            {audience.map((c) => (
              <tr key={c.key}>
                <Td><input type="checkbox" aria-label={`Chọn ${c.name || c.key}`} className="accent-primary" checked={selected.includes(c.key)} onChange={() => toggle(c.key)} /></Td>
                <Td><b>{c.name}</b><div className="text-muted-foreground">{c.account}</div></Td>
                <Td>{c.platform === "zalo" ? "Zalo" : "Facebook"} · {c.kind === "comment" ? "bình luận" : "tin nhắn"}</Td>
                <Td>{c.lastText.slice(0, 90)}</Td><Td>{c.idleDays} ngày</Td><Td>{c.maybeSentAt ? <span className="text-destructive">Có thể đã gửi, cần kiểm tra</span> : time(c.lastRemarketAt)}</Td>
              </tr>
            ))}
            {!audience.length && <tr><Td colSpan={6} className="py-6 text-center text-muted-foreground">Không có khách nào im lặng từ {applied.days} ngày. Giảm số ngày hoặc bấm Làm mới ở Hộp thư.</Td></tr>}
          </tbody>
        </Table>
      </Card>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Tin nhắn</h3>
        <Textarea rows={3} aria-label="Mẫu tin nhắn" value={template} onChange={(e) => setTemplate(e.target.value)} />
        <div className="text-muted-foreground">Biến: {"{ten}"} = tên khách, {"{tin_cu}"} = tin cuối của khách.</div>
        <Checkbox checked={useAi} onChange={(e) => setUseAi(e.target.checked)}>Dùng AI viết riêng cho từng khách (tốn credit mỗi khách)</Checkbox>
        <div className="flex gap-2"><Button size="sm" onClick={doPreview}>Xem trước</Button><Button size="sm" variant="default" disabled={busy} onClick={send}>{armed ? `Bấm lần nữa để gửi cho ${selected.length} khách` : "Gửi cho khách đã chọn"}</Button></div>
        {preview.map((p, i) => <div key={i} className="rounded-lg bg-muted p-2.5"><b>{p.name}:</b> {p.text}</div>)}
      </Card>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Các lượt đã chạy</h3>
        {runs.map((r) => (
          <div key={r.id}>
            <b>{time(r.at)}</b> · <Badge variant={r.status === "done" ? "ok" : r.status === "running" ? "info" : "default"}>{r.status === "running" ? "đang gửi" : r.status === "done" ? "xong" : "đã dừng"}</Badge> gửi {r.sent}/{r.total}, lỗi {r.failed}{" "}
            {r.status === "running" && <Button size="sm" variant="ghost" onClick={async () => { if (await attempt(() => api("POST", `/api/remarketing/runs/${r.id}/stop`))) await load(); }}>Dừng</Button>}
            {r.note && <div className="text-muted-foreground">{r.note}</div>}
            {r.status !== "running" && !!r.pending?.length && <Button size="sm" variant="ghost" disabled={busy} onClick={() => start({ keys: r.pending!, template: r.template, useAi: r.useAi })}>Gửi tiếp {r.pending.length} khách còn lại</Button>}
            {r.log.filter((l) => !l.ok).slice(-3).map((l, i) => <div key={i} className="text-destructive">{l.name}: {l.error}</div>)}
          </div>
        ))}
        {!runs.length && <div className="text-muted-foreground">Chưa chạy lượt nào.</div>}
      </Card>
    </div>
  );
}
