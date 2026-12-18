import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { OutreachCard } from "./item-card";
import { OutreachSettingsPanel } from "./settings";
import { STATUS_LABEL, STATUS_ORDER, type OutreachData } from "./types";

const SEND_POLL_MS = 2000;
const SEND_POLL_TRIES = 20; // ~40 s: the extension opens the tab, types, sends, then reports back
const fmtVariants = (n: number) => (n >= 1_000_000 ? "trên 1 triệu" : n >= 1000 ? `${Math.round(n / 1000)} nghìn` : String(n));

export function OutreachTab() {
  const { state } = useApp();
  const fb = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<OutreachData | null | undefined>(undefined); // undefined = loading, null = failed
  const [accountId, setAccountId] = useState("");
  const [limit, setLimit] = useState(0);
  const [drafting, setDrafting] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []); // reset on mount: StrictMode remounts effects

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (query.trim()) qs.set("q", query.trim());
    const d = await api<OutreachData>("GET", `/api/outreach${qs.size ? `?${qs}` : ""}`).catch(() => null);
    if (alive.current) setData(d);
    return d;
  }, [status, query]);
  // Search is debounced; the status filter reloads immediately (same effect, delay 0 vs 320 ms).
  useEffect(() => { const t = setTimeout(() => void load(), query ? 320 : 0); return () => clearTimeout(t); }, [load, query]);
  useEffect(() => { if (!accountId && fb[0]) setAccountId(fb[0].id); }, [fb, accountId]);
  useEffect(() => { if (data && !limit) setLimit(data.settings.perRun); }, [data, limit]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok); await load(); return true; } catch (e) { toast(`Lỗi: ${(e as Error).message}`); return false; }
  };

  const draft = async () => {
    if (!accountId) return toast("Chưa có tài khoản Facebook nào. Thêm tài khoản trước.");
    setDrafting(true);
    try {
      const r = await api<{ created?: number; skipped?: unknown[] }>("POST", "/api/outreach/draft", { accountId, limit: Math.max(1, Math.min(100, limit || data!.settings.perRun)) });
      const created = r.created || 0, skipped = r.skipped?.length || 0;
      toast(created ? `Đã soạn ${created} tin${skipped ? `, bỏ qua ${skipped} lead` : ""}` : "Không có lead mới nào để soạn (lead đã có tin rồi)");
      await load();
    } catch (e) { toast(`Soạn tin lỗi: ${(e as Error).message}`); } finally { setDrafting(false); }
  };
  const approveAll = async () => {
    const ids = (data?.items ?? []).filter((x) => x.status === "draft").map((x) => x.id);
    if (!ids.length) return toast("Không có tin nháp nào để duyệt");
    await run(() => api("POST", "/api/outreach/approve", { ids }), `Đã duyệt ${ids.length} tin`);
  };

  // Send via the extension: the server only queues it, so wait for the real result instead of claiming success.
  const sendNow = async (id: string) => {
    const item = data?.items.find((x) => x.id === id);
    if (!item) return;
    try {
      await api("POST", "/api/outreach/send", { id, accountId: item.accountId || null });
      toast("Đã chuyển tin cho extension, đang gửi…");
      await load();
      for (let i = 0; i < SEND_POLL_TRIES && alive.current; i++) {
        await new Promise((r) => setTimeout(r, SEND_POLL_MS));
        const fresh = await api<OutreachData>("GET", "/api/outreach").catch(() => null);
        const now = fresh?.items.find((x) => x.id === id);
        if (!now) return;
        if (now.status === "sent") { toast("Đã gửi xong."); return void load(); }
        if (now.status === "failed") { toast(`Gửi lỗi: ${now.error || "không rõ"}`); return void load(); }
      }
      if (!alive.current) return;
      const ext = await api<{ connected?: boolean }>("GET", "/api/extension/status").catch(() => null);
      toast(ext?.connected ? "Chưa thấy phản hồi từ extension. Tin vẫn ở trạng thái đang gửi — bấm Gửi lại sau ít phút." : "Extension chưa kết nối. Mở Chrome có extension rồi bấm Gửi lại — tin vẫn nằm trong hàng đợi.");
      await load();
    } catch (e) { toast(`Không gửi được: ${(e as Error).message}`); await load(); }
  };

  if (data === undefined) return null;
  if (data === null) return <Card><p className="m-0 text-muted-foreground">Không đọc được dữ liệu. Kiểm tra server còn chạy không.</p></Card>;
  const { items, stats, settings } = data;
  const pct = settings.daily ? Math.min(100, Math.round(((settings.daily - stats.leftToday) / settings.daily) * 100)) : 0;
  const kpis: [number, string][] = [[stats.total || 0, "tin trong hàng đợi"], [stats.draft || 0, "chờ duyệt"], [stats.approved || 0, "sẵn sàng gửi"], [stats.sent || 0, "đã gửi"]];

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-4 lg:grid-cols-[1fr_auto]">
        <div>
          <h3 className="mb-1 text-[15px] font-semibold">Chăm khách — nhắn tin riêng cho từng lead</h3>
          <p className="m-0 text-muted-foreground">Sau khi <b>Săn khách</b> tìm được người đang có nhu cầu, bước tiếp theo là nhắn tin riêng. Tin được <b>soạn sẵn theo mẫu</b> (mỗi người một câu khác nhau, không trùng), anh <b>duyệt tay</b> rồi mới gửi. Mặc định <b>không tự gửi</b> để tài khoản không bị Facebook gắn cờ spam.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {kpis.map(([n, label]) => <div key={label} className="grid min-w-24 rounded-lg bg-muted px-3 py-2"><span className="text-xl font-semibold">{n}</span><span className="text-xs text-muted-foreground">{label}</span></div>)}
          <div className="grid min-w-44 rounded-lg bg-muted px-3 py-2">
            <span className="text-xl font-semibold">{stats.leftToday}<small className="text-xs font-normal text-muted-foreground">/{settings.daily}</small></span>
            <span className="text-xs text-muted-foreground">còn lại hôm nay · {stats.sentToday || 0} đã gửi 24h</span>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-border"><i className="block h-full bg-primary" style={{ width: `${pct}%` }} /></div>
          </div>
        </div>
      </Card>

      <Card className="grid gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select className="w-auto" value={accountId} disabled={!fb.length} onChange={(e) => setAccountId(e.target.value)}>
            {fb.length ? fb.map((a) => <option key={a.id} value={a.id}>{a.label}</option>) : <option value="">— chưa có tài khoản Facebook —</option>}
          </Select>
          <Input className="w-[90px]" type="number" min={1} max={100} value={limit || settings.perRun} title="Số tin soạn mỗi lượt" onChange={(e) => setLimit(Number(e.target.value))} />
          <Button variant="default" disabled={drafting} onClick={draft}><Icon name="edit" size={14} />{drafting ? "Đang soạn…" : "Soạn tin cho lead mới"}</Button>
          <Button onClick={approveAll}><Icon name="check" size={14} />Duyệt tất cả nháp</Button>
          <a className={`${buttonVariants({ variant: "outline" })} ml-auto`} href="/api/outreach/export.csv" download><Icon name="download" size={14} />Xuất CSV</a>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-[340px] flex-1" placeholder="Tìm theo tên, SĐT, nội dung, nhóm…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </Select>
          <Button onClick={() => void load()}><Icon name="refresh" size={14} />Tải lại</Button>
        </div>
        <p className="m-0 text-xs text-muted-foreground">Mẫu tin hiện tại tạo được <b>{fmtVariants(stats.variantCount || 0)}</b> câu khác nhau — gần như không khách nào nhận trùng câu của khách khác, nên không bị Facebook coi là spam hàng loạt.</p>
      </Card>

      <OutreachSettingsPanel key={JSON.stringify(settings)} settings={settings} onSaved={() => void load()} />

      {items.length ? (
        <Card className="py-1">
          {items.map((it) => (
            <OutreachCard key={it.id} item={it}
              approve={() => run(() => api("POST", "/api/outreach/approve", { ids: [it.id] }), "Đã duyệt")}
              send={() => sendNow(it.id)}
              skip={() => run(() => api("POST", "/api/outreach/skip", { ids: [it.id] }), "Đã bỏ qua")}
              remove={() => { if (confirm("Xoá tin này khỏi hàng đợi?")) void run(() => api("DELETE", `/api/outreach/${it.id}`), "Đã xoá"); }}
              saveText={(text) => run(() => api("PATCH", `/api/outreach/${it.id}`, { text }), "Đã lưu nội dung")} />
          ))}
        </Card>
      ) : (
        <Card><p className="m-0"><b>Chưa có tin nào.</b></p><p className="m-0 text-muted-foreground">Bấm <b>“Soạn tin cho lead mới”</b> để tạo tin từ danh sách Săn khách. Nếu chưa có lead, hãy sang tab <b>Săn khách</b> quét một nhóm trước.</p></Card>
      )}
    </div>
  );
}
