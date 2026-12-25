import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { cn } from "@/shared/lib/utils";
import { filterGroups, pickRandom } from "@/shared/lib/group-filter";
import { useArmed } from "@/shared/ui/action-button";

export const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "—");
export const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—");
export const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
export const shotUrl = (p?: string) => (p ? `/shots/${String(p).split(/[\\/]/).pop()}` : "");

export function useFbAccounts() {
  const { state } = useApp();
  return (state?.accounts ?? []).filter((a) => a.platform === "facebook");
}
export function useAccountName() {
  const { state } = useApp();
  return (id: string) => state?.accounts.find((a) => a.id === id)?.label || "tài khoản đã xoá";
}

/** GET `path`, reload every `ms` while mounted. `error` is the last failure (data keeps its last value). */
export function usePolled<T>(path: string, ms = 20_000) {
  const load = useCallback((signal: AbortSignal) => get<T>(path, signal), [path]);
  const { data, error, reload } = useRemote(load, ms);
  return { data: data ?? null, error: error ?? "", reload };
}

/** Run an API call; success → optional toast, failure → error toast. Returns the result, or null on failure. */
export async function act<T>(fn: () => Promise<T>, ok?: string): Promise<T | null> {
  try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message); return null; }
}

const TONE: Record<string, string> = { ok: "text-success", info: "text-accent", warn: "text-warning" };
export function Stats({ items }: { items: [label: string, value: string | number, tone?: string][] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
      {items.map(([label, value, tone]) => <Card key={label}><div className="text-xs text-muted-foreground">{label}</div><div className={cn("text-[26px] font-semibold", tone && TONE[tone])}>{value}</div></Card>)}
    </div>
  );
}

export function TopLine({ desc, children }: { desc: ReactNode; children?: ReactNode }) {
  return <div className="flex items-start gap-3"><p className="text-muted-foreground">{desc}</p><div className="ml-auto shrink-0">{children}</div></div>;
}

export { Segmented as Seg } from "@/shared/ui/choice";

export const Empty = ({ children }: { children: ReactNode }) => <div className="py-8 text-center text-muted-foreground">{children}</div>;
export const LoadError = ({ message, retry }: { message: string; retry: () => unknown }) => <Alert variant="error">{message} <Button size="sm" onClick={() => void retry()}>Thử lại</Button></Alert>;

export function StatusPill({ on, onLabel, offLabel }: { on: boolean; onLabel: string; offLabel: string }) {
  return <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", on ? "bg-primary-soft text-success" : "bg-muted text-muted-foreground")}>{on ? onLabel : offLabel}</span>;
}

export const ConfirmDelete = ({ onConfirm }: { onConfirm: () => void }) => {
  const [armed, setArmed] = useArmed();
  return <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => (armed ? onConfirm() : setArmed(true))}>{armed ? "Bấm lần nữa để xoá" : "Xoá"}</Button>;
};

export const accountSelect = (accounts: { id: string; label: string }[], current?: string) => [
  // Id đã xoá phải hiện ra, không thì ô chọn trông như đang là tài khoản đầu tiên.
  ...(current && !accounts.some((a) => a.id === current) ? [<option key={current} value={current} disabled>— tài khoản đã xoá, chọn lại —</option>] : []),
  ...accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>),
];

/* ----------------------------------- group picker ----------------------------------- */
export interface PickedGroup { id: string; name: string }
interface GroupInfo extends PickedGroup { picture?: string }
type Approvals = Record<string, { approval?: string; why?: string }>;

/** Groups an account has joined, with search, select-all and (optionally) the approval check. `picked` is controlled by the caller. */
export function GroupPicker({ accountId, picked, onChange, label, withCheck }: { accountId: string; picked: Map<string, PickedGroup>; onChange: (m: Map<string, PickedGroup>) => void; label: string; withCheck?: boolean }) {
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [meta, setMeta] = useState<Approvals>({});
  const [state, setState] = useState<"loading" | "ok" | { error: string }>("loading");
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState({ id: "", n: 0 }); // chỉ đọc thật khi bấm nút, đúng tài khoản đã bấm
  const reads = asked.id === accountId ? asked.n : 0;

  useEffect(() => {
    let live = true;
    setState("loading");
    (async () => {
      try {
        const base = `/api/accounts/${accountId}/groups`;
        let d = await api<{ groups?: GroupInfo[] }>("GET", `${base}?cached=1`);
        if (reads) d = await api<{ groups?: GroupInfo[] }>("GET", base);
        const approvals: Approvals = withCheck ? await api<Approvals>("GET", `/api/mk/approvals/${accountId}`).catch(() => ({})) : {};
        if (live) { setGroups(d.groups ?? []); setMeta(approvals); setState("ok"); }
      } catch (e) { if (live) { setGroups([]); setState({ error: (e as Error).message }); } }
    })();
    return () => { live = false; };
  }, [accountId, withCheck, reads]);

  const matching = filterGroups(groups, query); // accent-insensitive; "Chọn hết"/"Ngẫu nhiên" only act on these
  const shown = filterGroups([...picked.values()].filter((g) => !groups.some((x) => x.id === g.id)), query).concat(matching); // picked groups missing from the list stay visible
  const selectable = matching.filter((g) => meta[g.id]?.approval !== "required");
  const toggle = (g: PickedGroup, on: boolean) => { const n = new Map(picked); if (on) n.set(g.id, { id: g.id, name: g.name }); else n.delete(g.id); onChange(n); };
  const selectAll = () => { const n = new Map(picked); for (const g of selectable) n.set(g.id, { id: g.id, name: g.name }); onChange(n); };
  const selectRandom = (count: number) => onChange(new Map(pickRandom(selectable, count).map((g) => [g.id, { id: g.id, name: g.name }])));
  const check = async () => {
    if (!picked.size) return toast("Chọn nhóm trước rồi bấm kiểm tra");
    await act(() => api("POST", "/api/mk/approvals", { accountId, groupIds: [...picked.keys()] }), `Đang kiểm ${picked.size} nhóm ngầm, mất khoảng ${Math.ceil(picked.size * 12 / 60)} phút. Mở lại trang này để xem nhãn.`);
  };

  return (
    <div className="mt-3 block text-[13px] text-muted-foreground">{label} <b className="text-foreground">{picked.size ? `${picked.size} đã chọn` : ""}</b>
      <div className="mt-1 flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm nhóm…" />
        <Button size="sm" variant="ghost" onClick={selectAll}>Chọn hết kết quả lọc</Button>
        <span className="flex items-center gap-1" role="group" aria-label="Bốc ngẫu nhiên trong kết quả lọc">
          <span>Ngẫu nhiên:</span>
          {[10, 20, 50, 100].map((n) => <Button key={n} size="sm" variant="ghost" disabled={!selectable.length} onClick={() => selectRandom(n)} title={`Bốc ${Math.min(n, selectable.length)} nhóm ngẫu nhiên, thay lựa chọn hiện có`}>{n}</Button>)}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(new Map())}>Bỏ chọn</Button>
        <Button size="sm" variant="ghost" disabled={state === "loading"} onClick={() => setAsked({ id: accountId, n: reads + 1 })}>Đọc danh sách nhóm</Button>
        {withCheck && <Button size="sm" variant="ghost" onClick={check}>Kiểm tra nhóm cần duyệt</Button>}
      </div>
      {state === "ok" && <div className="mt-1 text-xs">{query ? `${matching.length}/${groups.length} nhóm khớp` : `${groups.length} nhóm`}{withCheck && ` · ${selectable.length} nhóm chọn được (bỏ nhóm cần duyệt)`}</div>}
      <div className="mt-1.5 grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
        {state === "loading" && <span>đang đọc nhóm…</span>}
        {typeof state === "object" && <span className="text-destructive sm:col-span-2">{state.error}</span>}
        {state === "ok" && !shown.length && <span>Chưa có nhóm nào được đọc.</span>}
        {state !== "loading" && shown.map((g) => {
          const a = meta[g.id];
          return (
            <label key={g.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="checkbox" className="accent-primary" checked={picked.has(g.id)} onChange={(e) => toggle(g, e.target.checked)} />
              {(g as GroupInfo).picture && <img src={(g as GroupInfo).picture} alt="" className="size-6 rounded object-cover" />}
              <span className="truncate">{g.name}</span>
              {a?.approval === "required" && <em className="rounded bg-warning-soft px-1.5 text-[11px] not-italic text-warning" title={a.why}>cần duyệt</em>}
              {a?.approval === "instant" && <em className="rounded bg-primary-soft px-1.5 text-[11px] not-italic text-success">đăng ngay</em>}
            </label>
          );
        })}
      </div>
    </div>
  );
}
