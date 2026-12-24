import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { RotationEditor } from "./rotation-editor";
import { act, ConfirmDelete, Empty, LoadError, Seg, Stats, TopLine, clock, fmt, shotUrl, useAccountName, useFbAccounts, usePolled } from "./shared";

export interface HistoryRow { status: string; at: string; group?: string; error?: string; note?: string; url?: string; shot?: string; variant?: number }
export interface Rotation {
  id?: string; name: string; accountId: string; status: string; groups: { id: string; name: string }[]; variants: string[]; images?: string[]; link?: string; format?: string; background?: number;
  aiRewrite?: boolean; skipApproval?: boolean; autoLike?: boolean; firstComment?: string; gapMin: number; gapMax: number; startAt?: string; dryRun?: boolean; nextAt?: string; eta?: string;
  stats: { total: number; left: number; ok: number; pending: number; skipped: number; failed: number; dry?: number; unsure?: number; rewritten?: number; rewriteFailed?: number }; history?: HistoryRow[]; results?: unknown;
}

const STATUS: Record<string, [string, string]> = { draft: ["Nháp", "bg-muted text-muted-foreground"], rewriting: ["Đang viết lại", "bg-warning-soft text-warning"], running: ["Đang chạy", "bg-warning-soft text-warning"], paused: ["Tạm dừng", "bg-muted text-muted-foreground"], done: ["Xong", "bg-primary-soft text-success"] };
const RESULT: Record<string, string> = { ok: "Đã đăng", pending: "Chờ duyệt", skipped: "Bỏ qua", failed: "Lỗi", dry: "Chạy thử", unsure: "Cần kiểm tra", wait: "Chờ", warn: "Lưu ý", info: "", skip: "Bỏ qua" };
const RESULT_COLOR: Record<string, string> = { ok: "text-success", failed: "text-destructive", pending: "text-warning", unsure: "text-warning" };
const ACTION_TOAST: Record<string, string> = { start: "Đã bắt đầu", pause: "Đã tạm dừng", reset: "Đã đặt lại", retry: "Đang chạy lại nhóm lỗi", rewrite: "Đang viết lại các bản lỗi" };

export function RotateTab() {
  const { data: list, error, reload } = usePolled<Rotation[]>("/api/mk/rotations");
  const [view, setView] = useState<"queue" | "history">("queue");
  const [editing, setEditing] = useState<Rotation | "new" | null>(null);
  const accountName = useAccountName();
  const fbs = useFbAccounts();
  if (error && !list) return <LoadError message={error} />;
  if (!list) return null;

  const sum = (k: keyof Rotation["stats"]) => list.reduce((n, r) => n + (r.stats?.[k] || 0), 0);
  const running = list.filter((r) => r.status === "running").length;
  const rows = list.flatMap((r) => (r.history ?? []).filter((h) => h.group).map((h) => ({ ...h, name: r.name }))).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 300);
  const doAction = async (r: Rotation, a: string) => { await act(() => api("POST", `/api/mk/rotations/${r.id}/${a}`), ACTION_TOAST[a]); await reload(); };

  const open = (r: Rotation | "new") => (fbs.length ? setEditing(r) : toast("Cần thêm một tài khoản Facebook trước"));

  return (
    <div className="grid gap-3.5">
      <TopLine desc="Đăng một bài vào nhiều nhóm, mỗi nhóm cách nhau ngẫu nhiên. Xoay vòng tối đa 4 phiên bản nội dung, tự bỏ qua nhóm phải chờ duyệt."><Button variant="default" size="sm" onClick={() => open("new")}>＋ Soạn bài đăng nhóm</Button></TopLine>
      <Stats items={[["Đang chạy", running, running ? "info" : ""], ["Đã lên bài", sum("ok"), "ok"], ["Chờ duyệt / bỏ qua", `${sum("pending")} / ${sum("skipped")}`, sum("pending") ? "warn" : ""]]} />
      <div><Seg value={view} onChange={setView} options={[["queue", "Hàng đợi & lịch"], ["history", "Lịch sử"]]} /></div>
      {view === "queue" ? (
        list.length ? <div className="grid gap-3.5">{list.map((r) => <RotationCard key={r.id} r={r} account={accountName(r.accountId)} onAction={(a) => doAction(r, a)} onEdit={() => open(r)}
          onCopy={() => open({ ...r, id: undefined, name: `${r.name} (bản sao)`, results: {} })} onDelete={async () => { await act(() => api("DELETE", `/api/mk/rotations/${r.id}`), "Đã xoá"); await reload(); }} />)}</div>
          : <Empty>Chưa có lượt đăng nào. Bấm “Soạn bài đăng nhóm” để bắt đầu.</Empty>
      ) : rows.length ? (
        <Card className="overflow-auto p-0"><Table>
          <thead><tr><Th>Lúc</Th><Th>Lượt</Th><Th>Nhóm</Th><Th>Kết quả</Th><Th>Ghi chú</Th></tr></thead>
          <tbody>{rows.map((h, i) => (
            <tr key={i}>
              <Td className="whitespace-nowrap">{fmt(h.at)}</Td><Td>{h.name}</Td><Td>{h.group}</Td>
              <Td><span className={cn("font-semibold", RESULT_COLOR[h.status])}>{RESULT[h.status] ?? h.status}</span>{h.variant ? <span className="text-muted-foreground"> · bản {h.variant}</span> : null}</Td>
              <Td>{h.url && <><a className="text-primary" href={h.url} target="_blank" rel="noopener noreferrer">mở</a>{" "}</>}{h.shot && <><a className="text-primary" href={shotUrl(h.shot)} target="_blank" rel="noreferrer">ảnh chụp</a>{" "}</>}{h.error || h.note}</Td>
            </tr>
          ))}</tbody>
        </Table></Card>
      ) : <Empty>Chưa có lịch sử.</Empty>}
      {editing && <RotationEditor rotation={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setView("queue"); void reload(); }} />}
    </div>
  );
}

function RotationCard({ r, account, onAction, onEdit, onCopy, onDelete }: { r: Rotation; account: string; onAction: (a: string) => void; onEdit: () => void; onCopy: () => void; onDelete: () => void }) {
  const [label, cls] = STATUS[r.status] ?? [r.status, ""];
  const s = r.stats;
  const pct = s.total ? Math.round(((s.total - s.left) / s.total) * 100) : 0;
  return (
    <Card className="grid gap-2.5">
      <header className="flex items-center gap-3">
        <div className="min-w-0"><h3 className="m-0 text-[13.5px] font-semibold">{r.name}</h3><div className="text-muted-foreground">{account} · {s.total} nhóm · {r.variants.length} phiên bản{r.dryRun && <> · <b>chạy thử</b></>}</div></div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", cls)}>{label}</span>
      </header>
      <div className="h-1.5 overflow-hidden rounded bg-muted" title={`${pct}%`}><i className="block h-full bg-primary" style={{ width: `${pct}%` }} /></div>
      <div className="flex flex-wrap gap-x-4 text-[13px] text-muted-foreground">
        <span>Đã đăng <b className="text-foreground">{s.ok}</b></span><span>Chờ duyệt <b className="text-foreground">{s.pending}</b></span><span>Bỏ qua <b className="text-foreground">{s.skipped}</b></span><span>Lỗi <b className="text-foreground">{s.failed}</b></span>
        {!!s.unsure && <span>Cần kiểm tra <b className="text-warning">{s.unsure}</b></span>}
        {!!s.dry && <span>Chạy thử <b className="text-foreground">{s.dry}</b></span>}<span>Còn <b className="text-foreground">{s.left}</b></span>
      </div>
      {r.status === "rewriting" && <div className="text-muted-foreground">Đang viết lại bằng AI: <b>{s.rewritten ?? 0}/{s.total}</b> bản{!!s.rewriteFailed && <> · {s.rewriteFailed} lỗi</>}. Xong mới bắt đầu đăng.</div>}
      {r.aiRewrite && r.status !== "rewriting" && !!s.rewriteFailed && <div className="text-muted-foreground">{s.rewriteFailed} bản AI viết lỗi — các nhóm đó sẽ đăng bản gốc.</div>}
      {r.status === "running" && <div className="text-muted-foreground">Nhóm tiếp theo lúc <b>{clock(r.nextAt)}</b>{r.eta && <> · dự kiến xong khoảng <b>{clock(r.eta)}</b></>} · cách nhau {r.gapMin}–{r.gapMax} giây</div>}
      {!!r.history?.length && (
        <div className="grid gap-1 text-xs">
          {r.history.slice(0, 6).map((h, i) => (
            <div key={i} className="rounded-lg bg-muted px-2 py-1">
              <span className={cn("font-semibold", RESULT_COLOR[h.status])}>{RESULT[h.status] ?? h.status}</span> <span className="text-muted-foreground">{fmt(h.at)} {h.group}</span>
              {(h.error || h.note) && <div>{h.error || h.note}</div>}
              {h.shot && <div><a className="text-primary" href={shotUrl(h.shot)} target="_blank" rel="noreferrer">xem ảnh chụp</a></div>}
            </div>
          ))}
        </div>
      )}
      <footer className="flex flex-wrap gap-1.5">
        {r.status === "running" || r.status === "rewriting" ? <Button size="sm" onClick={() => onAction("pause")}>Tạm dừng</Button>
          : s.left ? <Button size="sm" variant="default" onClick={() => onAction("start")}>{r.status === "paused" ? "Chạy tiếp" : "Bắt đầu"}</Button>
          : <Button size="sm" onClick={() => onAction("reset")}>Đăng lại từ đầu</Button>}
        {!!s.failed && r.status !== "running" && r.status !== "rewriting" && <Button size="sm" onClick={() => onAction("retry")}>Chạy lại nhóm lỗi</Button>}
        {r.aiRewrite && !!s.rewriteFailed && !!s.left && r.status !== "rewriting" && <Button size="sm" onClick={() => onAction("rewrite")}>Viết lại các bản lỗi</Button>}
        {r.status !== "running" && r.status !== "rewriting" && <Button size="sm" variant="ghost" onClick={onEdit}>Sửa</Button>}
        <Button size="sm" variant="ghost" onClick={onCopy}>Nhân bản</Button>
        <ConfirmDelete onConfirm={onDelete} />
      </footer>
    </Card>
  );
}

