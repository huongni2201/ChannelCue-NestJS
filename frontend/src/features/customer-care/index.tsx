import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Stats } from "@/shared/ui/stats";
import { Icon } from "@/shared/ui/icons";
import { Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { useRemote } from "@/shared/lib/use-remote";
import { api, get } from "@/dashboard/api";
import { OutreachCard } from "./item-card";
import { OutreachSettingsPanel } from "./settings";
import { STATUS_LABEL, STATUS_ORDER, type OutreachData } from "./types";

const SEND_POLL_MS = 2000;
const SEND_POLL_TRIES = 45; // ~90 s: the app opens the browser, types, sends, then reports back
const fmtVariants = (n: number) => (n >= 1_000_000 ? "trên 1 triệu" : n >= 1000 ? `${Math.round(n / 1000)} nghìn` : String(n));

export function OutreachTab() {
  const { state } = useApp();
  const fb = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");

  const [accountId, setAccountId] = useState("");
  const [limit, setLimit] = useState(0);
  const [drafting, setDrafting] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []); // reset on mount: StrictMode remounts effects

  const read = useCallback(async (signal: AbortSignal) => {
    if (query) await new Promise(resolve => setTimeout(resolve, 320));
    signal.throwIfAborted();
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (query.trim()) qs.set("q", query.trim());
    return get<OutreachData>("/api/outreach?" + qs, signal);
  }, [status, query]);
  const { data, error, reload: load } = useRemote(read, undefined, { keepPrevious: true });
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
      toast(created ? `Đã soạn ${created} tin${skipped ? `, bỏ qua ${skipped} khách` : ""}` : "Không có khách mới nào để soạn (khách đã có tin rồi)");
      await load();
    } catch (e) { toast(`Soạn tin lỗi: ${(e as Error).message}`); } finally { setDrafting(false); }
  };
  const approveAll = async () => {
    const ids = (data?.items ?? []).filter((x) => x.status === "draft").map((x) => x.id);
    if (!ids.length) return toast("Không có tin nháp nào để duyệt");
    await run(() => api("POST", "/api/outreach/approve", { ids }), `Đã duyệt ${ids.length} tin`);
  };

  // The app sends it in its own browser: the server only queues it, so wait for the real result instead of claiming success.
  const sendNow = async (id: string) => {
    const item = data?.items.find((x) => x.id === id);
    if (!item) return;
    try {
      await api("POST", "/api/outreach/send", { id, accountId: item.accountId || accountId || null });
      toast("Đã xếp tin, app đang gửi…");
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
      toast("Chưa có kết quả, tin vẫn ở trạng thái đang gửi. Xem Nhật ký và kiểm tra Messenger trước khi gửi lại.");
      await load();
    } catch (e) { toast(`Không gửi được: ${(e as Error).message}`); await load(); }
  };

  if (!data && !error) return <p role="status">Đang tải…</p>;
  if (!data) return <Card role="alert">{error} <Button onClick={load}>Thử lại</Button></Card>;
  const { items, stats, settings } = data;

  return (
    <div className="grid gap-3.5">
      <p className="max-w-[90ch] text-muted-foreground">Nhắn riêng cho người có nhu cầu mà <b>Tìm khách</b> tìm được. Tin soạn theo mẫu, mỗi người một câu khác nhau. Bạn duyệt rồi mới gửi, trừ khi bật tự gửi trong Cấu hình nhắn tin.</p>
      <Stats items={[
        ["Tin trong hàng đợi", stats.total || 0], ["Chờ duyệt", stats.draft || 0, stats.draft ? "warn" : ""], ["Sẵn sàng gửi", stats.approved || 0], ["Đã gửi", stats.sent || 0],
        ["Còn được gửi hôm nay", <>{stats.leftToday}<small className="text-xs font-normal text-muted-foreground"> / {settings.daily}</small></>],
      ]} />

      <Card className="grid gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select className="w-auto" aria-label="Tài khoản gửi" value={accountId} disabled={!fb.length} onChange={(e) => setAccountId(e.target.value)}>
            {fb.length ? fb.map((a) => <option key={a.id} value={a.id}>{a.label}</option>) : <option value="">— chưa có tài khoản Facebook —</option>}
          </Select>
          <Input className="w-[90px]" aria-label="Số tin soạn mỗi lượt" type="number" min={1} max={100} value={limit || settings.perRun} title="Số tin soạn mỗi lượt" onChange={(e) => setLimit(Number(e.target.value))} />
          <Button variant="default" disabled={drafting} onClick={draft}><Icon name="edit" size={14} />{drafting ? "Đang soạn…" : "Soạn tin cho khách mới"}</Button>
          <Button onClick={approveAll}><Icon name="check" size={14} />Duyệt tất cả nháp</Button>
          <a className={`${buttonVariants({ variant: "outline" })} ml-auto`} href="/api/outreach/export.csv" download><Icon name="download" size={14} />Xuất CSV</a>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-[200px] max-w-[340px] flex-1" aria-label="Tìm tin" placeholder="Tìm theo tên, SĐT, nội dung, nhóm…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select className="w-auto" aria-label="Lọc theo trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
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
        <Card><p className="m-0"><b>Chưa có tin nào.</b></p><p className="m-0 text-muted-foreground">Bấm <b>“Soạn tin cho khách mới”</b> để tạo tin từ khách đã tìm được. Nếu chưa có khách, hãy vào <b>Tìm khách › Khách tiềm năng › Tất cả khách & SĐT</b> quét một nhóm trước.</p></Card>
      )}
    </div>
  );
}
