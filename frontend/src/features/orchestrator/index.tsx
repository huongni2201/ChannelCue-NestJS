import { navigateTo } from "@/dashboard/navigation";
import { useCallback, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/choice";
import { Icon, type IconName } from "@/shared/ui/icons";
import { toast } from "@/shared/ui/toast";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { ALL_KEYS } from "@shared/nav";
import { activityText } from "@/shared/lib/activity-text";
import type { Activity } from "@shared/activity";
import { cn } from "@/shared/lib/utils";

const WHO: Record<string, { label: string; icon: IconName }> = { human: { label: "Người điều phối", icon: "user" }, ai: { label: "Trợ lý AI", icon: "sparkle" }, schedule: { label: "Lịch tự động", icon: "clock" } };
const KIND_ICON: Record<string, IconName> = { post: "edit", comment: "message", campaign: "target", engagement: "heart", outreach: "mail", agentRun: "sparkle", job: "refresh" };
const KIND_COLOR: Record<string, string> = { post: "bg-primary-soft text-primary", comment: "bg-info-soft text-info", campaign: "bg-ig/10 text-ig", engagement: "bg-destructive-soft text-destructive", outreach: "bg-warning-soft text-warning", agentRun: "bg-accent-soft text-accent", job: "bg-muted text-muted-foreground" };
const PLACES: Record<string, { label: string; icon: IconName; color: string }> = {
  page: { label: "Trang", icon: "globe", color: "bg-fb/10 text-fb" },
  group: { label: "Nhóm", icon: "users", color: "bg-warning-soft text-warning" },
  profile: { label: "Cá nhân", icon: "user", color: "bg-info-soft text-info" },
  instagram: { label: "Instagram", icon: "instagram", color: "bg-ig/10 text-ig" },
};
const LIVE = new Set(["publishing", "running", "sending", "queued", "active", "approved"]);
const FILTERS: [string, string][] = [["", "Tất cả"], ["human", "Người"], ["ai", "AI"], ["schedule", "Lịch"]];
const REFRESH_MS = 5000;

interface Row { who: string; kind: string; kindLabel?: string; title?: string; detail?: string; note?: string; status: string; statusLabel?: string; at?: string; href?: string; account?: { label?: string }; places?: Record<string, number>; progress?: Activity }
interface Data { counts?: Record<string, number>; rows?: Row[] }
interface QueueStats {
  byStatus?: Record<string, number>; byCreatedBy?: Record<string, number>; lockedAccounts?: number;
  loop?: { running?: boolean; tickMs?: number; ticks?: number }; tickers?: { label?: string; name?: string; lastError?: unknown }[];
}

const fmt = (iso?: string) => {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "—" : new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
};
const rel = (iso?: string) => {
  const t = Date.parse(iso ?? "");
  if (Number.isNaN(t)) return "";
  const d = t - Date.now(), a = Math.abs(d);
  const [unit, ms] = a < 60_000 ? ["giây", 1000] : a < 3_600_000 ? ["phút", 60_000] : a < 86_400_000 ? ["giờ", 3_600_000] : ["ngày", 86_400_000];
  const n = Math.round(a / (ms as number));
  return d >= 0 ? `${n} ${unit} nữa` : `${n} ${unit} trước`;
};

/** An orchestrator row points at a page with "#key"; map it onto a page key the shell knows. */
const HREF_ALIAS: Record<string, string> = { planner: "calendar", outreach: "customer-care" };
const pageOf = (href: string) => { const k = href.replace("#", ""); return ALL_KEYS.has(k) ? k : HREF_ALIAS[k] ?? ""; };

export function OrchestratorTab() {
  const [filter, setFilter] = useState("");
  const [place, setPlace] = useState("");
  const readBoard = useCallback((signal: AbortSignal) => get<Data>("/api/orchestrator" + (filter ? "?who=" + encodeURIComponent(filter) : ""), signal), [filter]);
  const readNext = useCallback((signal: AbortSignal) => get<{ next?: { what: string; at?: string } }>("/api/orchestrator/next", signal), []);
  const readQueue = useCallback((signal: AbortSignal) => get<QueueStats>("/api/tasks/stats", signal), []);
  const { data, error, reload: load } = useRemote(readBoard, REFRESH_MS);
  const { data: nextResult } = useRemote(readNext, REFRESH_MS);
  const { data: queue } = useRemote(readQueue, REFRESH_MS);
  const next = nextResult?.next ?? null;

  if (!data) return error ? <Alert variant="error">Không tải được bảng điều phối: {error} <Button onClick={load}>Thử lại</Button></Alert> : null;
  const c = data.counts ?? {};
  const all = data.rows ?? [];
  const rows = place ? all.filter((r) => r.places?.[place]) : all;
  const placeChips = Object.entries(PLACES).map(([k, p]) => ({ k, ...p, n: all.filter((r) => r.places?.[k]).length })).filter((p) => p.n || p.k === place);
  const stats: [string, number, string][] = [["Tổng việc đang treo", c.total, ""], ["Đang chạy ngay", c.live, "text-warning"], ["Người điều phối", c.human, ""], ["Trợ lý AI", c.ai, "text-accent"], ["Lịch tự động", c.schedule, ""]];

  return (
    <div className="grid grid-cols-1 gap-3.5">
      {error && <Alert variant="error">Không cập nhật được: {error} <Button onClick={load}>Thử lại</Button></Alert>}
      <div className="flex items-start gap-3">
        <p className="text-muted-foreground">Mọi việc đang treo trong hệ thống — gộp từ bài hẹn giờ, chiến dịch, tương tác, chăm khách, lượt chạy AI và job tự động. Mỗi dòng gắn nhãn <b>ai</b> khởi xướng.</p>
        <Button size="sm" className="ml-auto shrink-0" onClick={() => { void load().then(() => toast("Đã làm mới")); }}><Icon name="refresh" size={14} />Làm mới</Button>
      </div>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
        {stats.map(([label, n, color]) => <Card key={label}><div className="text-xs text-muted-foreground">{label}</div><div className={cn("text-[26px] font-semibold", color)}>{n || 0}</div></Card>)}
      </div>
      <Card className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary"><Icon name={next ? "skip" : "check"} size={16} /></span>
        {next ? <><div><b>Tiếp theo:</b> {next.what}</div><span className="ml-auto text-muted-foreground">{fmt(next.at)} · {rel(next.at)}</span></> : <div className="text-muted-foreground">Không có việc nào đang hẹn giờ. Hàng đợi trống.</div>}
      </Card>
      <QueueBlock stats={queue ?? null} />
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map(([k, label]) => <Chip key={k} active={k === filter} onClick={() => setFilter(k)}>{label} <b>{(k ? c[k] : c.total) || 0}</b></Chip>)}
      </div>
      {placeChips.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Nơi đăng bài:</span>
        <Chip active={!place} onClick={() => setPlace("")}>Tất cả</Chip>
        {placeChips.map((p) => <Chip key={p.k} active={p.k === place} onClick={() => setPlace(p.k)}><Icon name={p.icon} size={13} /> {p.label} <b>{p.n}</b></Chip>)}
      </div>}
      {rows.length ? <div className="grid grid-cols-1 gap-1.5">{rows.map((r, i) => <RowView key={i} row={r} />)}</div>
        : <Card><p className="m-0 text-muted-foreground">Không có việc nào{filter || place ? " thuộc nhóm này" : ""}. Mọi thứ đã xử lý xong.</p></Card>}
      <p className="text-xs text-muted-foreground">Tự làm mới mỗi 5 giây khi đang mở tab này. Nhấn một dòng để tới màn hình tương ứng.</p>
    </div>
  );
}

function RowView({ row: r }: { row: Row }) {
  const who = WHO[r.who] ?? WHO.human;
  const page = r.href ? pageOf(r.href) : "";
  const places = Object.entries(r.places ?? {}).filter(([k]) => PLACES[k]);
  // Bài chỉ đăng một loại nơi thì icon mang luôn màu của loại đó.
  const only = places.length === 1 ? PLACES[places[0][0]] : undefined;
  const body = (
    <>
      <div title={who.label} className={cn("grid size-8 flex-none place-items-center rounded-lg", only?.color ?? KIND_COLOR[r.kind] ?? "bg-muted text-muted-foreground")}><Icon name={only?.icon ?? KIND_ICON[r.kind] ?? "activity"} size={15} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex gap-2"><b className="truncate">{r.title || "(không tiêu đề)"}</b><span className="text-xs text-muted-foreground">{r.kindLabel}</span></div>
        <div className="text-xs text-muted-foreground">{r.detail}{r.detail && r.account?.label ? " · " : ""}{r.account?.label}</div>
        {places.length > 0 && <div className="mt-1 flex flex-wrap gap-1 text-xs">{places.map(([k, n]) => <span key={k} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", PLACES[k].color)}><Icon name={PLACES[k].icon} size={12} />{PLACES[k].label} {n}</span>)}</div>}
        {r.progress && <div className="text-xs font-medium text-warning">{activityText(r.progress)}</div>}
        {r.note && <div className="text-xs">{r.note}</div>}
      </div>
      <div className="flex flex-none flex-col items-end gap-0.5 text-xs">
        <span className={cn("rounded-full px-2 py-0.5", LIVE.has(r.status) ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground")}>{r.statusLabel || r.status}</span>
        <span className="text-muted-foreground" title={r.at}>{rel(r.at) || fmt(r.at)}</span>
      </div>
    </>
  );
  const cls = cn("flex items-center gap-3 rounded-xl border bg-card p-2.5 text-left", LIVE.has(r.status) && "border-warning");
  return page ? <button className={cn(cls, "w-full hover:bg-muted")} onClick={() => navigateTo(page)}>{body}</button> : <div className={cls}>{body}</div>;
}

// Shows the real executor queue and loop health: a dead loop would otherwise look like a calm "0 waiting".
function QueueBlock({ stats }: { stats: QueueStats | null }) {
  if (!stats) return <Card><p className="m-0 text-muted-foreground">Không đọc được hàng đợi công việc (máy chủ chưa bật bộ thực thi).</p></Card>;
  const s = stats.byStatus ?? {}, by = stats.byCreatedBy ?? {}, loop = stats.loop ?? {};
  const tickers = stats.tickers ?? [];
  const failing = tickers.filter((t) => t.lastError);
  const cells: [string, number, string][] = [["Đang chờ", s.queued || 0, ""], ["Đang chạy", s.running || 0, "text-warning"], ["Tạm hoãn", s.blocked || 0, ""], ["Xong", s.done || 0, "text-success"], ["Hỏng", (s.failed || 0) + (s.dead || 0), "text-destructive"]];
  return (
    <Card className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <b>Hàng đợi công việc</b>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs", loop.running ? "bg-primary-soft text-success" : "bg-destructive-soft font-semibold text-destructive")}>
          {loop.running ? `Đang chạy · nhịp ${Math.round((loop.tickMs || 10_000) / 1000)} giây · đã ${loop.ticks || 0} nhịp` : "ĐÃ DỪNG — không việc nào được nhặt ra chạy"}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {cells.map(([label, n, color]) => <div key={label} className="rounded-lg bg-muted p-2 text-center"><div className={cn("text-xl font-semibold", color)}>{n}</div><div className="text-xs text-muted-foreground">{label}</div></div>)}
      </div>
      <div className="flex flex-wrap gap-3 text-xs">
        {([["human", "Người"], ["ai", "AI"], ["schedule", "Lịch"]] as const).map(([k, label]) => <span key={k}>{label}: <b>{by[k] || 0}</b></span>)}
        {!!stats.lockedAccounts && <span className="inline-flex items-center gap-1"><Icon name="lock" size={13} className="text-warning" />{stats.lockedAccounts} kênh đang bận</span>}
        <span className="text-muted-foreground">{tickers.length} bộ nền · {tickers.length - failing.length} chạy tốt</span>
      </div>
      {failing.length > 0 && <Alert variant="warning">{failing.length} bộ nền đang lỗi: {failing.map((t) => t.label || t.name).join(", ")}. Việc của bộ đó sẽ không tự chạy.</Alert>}
    </Card>
  );
}
