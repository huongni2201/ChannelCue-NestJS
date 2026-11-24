import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { AccountAvatar } from "@/components/account-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { openAddChannel } from "@/lib/add-channel";
import { filterGroups, pickRandom } from "@/lib/group-filter";
import { cn } from "@/lib/utils";
import { Picture } from "../picture";
import { targetKey, type FbScope, type Target, type TargetType } from "../post-model";

interface Dest { id: string; name: string; picture?: string }
export interface Destinations { profile?: Dest; pages: Dest[]; groups: Dest[]; instagram: Dest[]; errors?: string[] }

// Destinations per account are slow to read (live Facebook), so they are cached for the session.
const cache = new Map<string, Destinations>();

export function useDestinations(accountId: string) {
  const [data, setData] = useState<Destinations | null>(cache.get(accountId) ?? null);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    const fresh = nonce > 0;
    if (!fresh && cache.has(accountId)) { setData(cache.get(accountId)!); setError(""); return; }
    setData(null); setError("");
    api<Destinations>("GET", `/api/accounts/${accountId}/destinations${fresh ? "" : "?cached=1"}`)
      .then((raw) => { const d: Destinations = { ...raw, pages: raw.pages ?? [], groups: raw.groups ?? [], instagram: raw.instagram ?? [] }; cache.set(accountId, d); if (live) setData(d); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [accountId, nonce]);
  return { data, error, reload: () => { cache.delete(accountId); setNonce((n) => n + 1); } };
}

type Row = Dest & { type: TargetType; sub: string };
const nameOf = { page: "trang", profile: "trang", group: "nhóm", comment: "trang" } as const;

/**
 * Where a Facebook post goes. "page"/"comment": your profile and Pages as cards (the account that posts or comments).
 * "group": a searchable list with select-all and random pick that both act on the filtered rows only.
 */
export function DestinationPicker({ picked, onToggle, onPickMany, accountId, setAccountId, scope }: {
  picked: Map<string, Target>; onToggle: (t: Target, on: boolean) => void; onPickMany: (ts: Target[], replace: boolean) => void;
  accountId: string; setAccountId: (id: string) => void; scope: FbScope;
}) {
  const { state } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [query, setQuery] = useState("");
  const { data, error, reload } = useDestinations(accountId);
  const account = accounts.find((a) => a.id === accountId);
  const isGroup = scope === "group";
  useEffect(() => setQuery(""), [scope]); // a filter typed for groups must not hide Pages

  if (!accounts.length) return <div className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">Chưa có tài khoản Facebook. <Button size="sm" onClick={openAddChannel}>Thêm kênh</Button></div>;

  const profileRow: Row[] = !data || !account ? [] : [{ id: "", name: data.profile?.name || account.profileName || account.label, picture: data.profile?.picture || account.picture, type: "profile", sub: "Trang cá nhân" }];
  const pageRows: Row[] = (data?.pages ?? []).map((x) => ({ ...x, type: "page", sub: "Trang bạn quản lý" }));
  const rows: Row[] = !data || !account ? [] : scope === "group" ? data.groups.map((x): Row => ({ ...x, type: "group", sub: "Nhóm đã tham gia" }))
    : scope === "profile" ? profileRow : scope === "page" ? pageRows : [...profileRow, ...pageRows];
  const items = filterGroups(rows, query);
  const showSearch = scope !== "profile" && (isGroup || rows.length > 6);
  const toTarget = (x: Row): Target => ({ accountId, type: x.type, targetId: x.type === "profile" ? "" : String(x.id), targetName: x.type === "profile" ? "" : x.name, picture: x.picture || "" });
  const countFor = (id: string) => [...picked.values()].filter((t) => t.accountId === id).length;
  const empty = query ? "Không có kết quả." : isGroup ? "Chưa tải được danh sách nhóm. Bấm ↻ để tải lại." : "Tài khoản này chưa quản lý trang nào.";

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {accounts.map((a) => {
          const n = countFor(a.id);
          return (
            <button key={a.id} onClick={() => { setAccountId(a.id); setQuery(""); }} className={cn("flex items-center gap-2 rounded-xl border px-2 py-1 text-[13px]", a.id === accountId && "border-primary bg-primary-soft")}>
              <AccountAvatar account={a} className="size-6 text-[10px]" /><span className="max-w-[140px] truncate">{a.profileName || a.label}</span>
              {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{n}</span>}
            </button>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          {showSearch && <Input aria-label={`Tìm ${nameOf[scope]}`} className="h-8 w-44" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Tìm ${nameOf[scope]}…`} />}
          <Button size="sm" variant="ghost" title="Tải lại từ Facebook" aria-label="Tải lại từ Facebook" onClick={reload}>↻</Button>
        </div>
      </div>

      {isGroup && (
        <div className="flex flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
          <Button size="sm" variant="ghost" disabled={!items.length} onClick={() => onPickMany(items.map(toTarget), false)}>{query ? "Chọn hết kết quả lọc" : "Chọn hết"}</Button>
          <span role="group" aria-label="Bốc ngẫu nhiên trong kết quả lọc" className="flex items-center gap-1">Ngẫu nhiên{query && ` trong ${items.length} nhóm lọc`}:
            {[10, 20, 50, 100].map((n) => <Button key={n} size="sm" variant="ghost" disabled={!items.length} title={`Bốc ${Math.min(n, items.length)} nhóm trong kết quả lọc, thay lựa chọn hiện có`} onClick={() => onPickMany(pickRandom(items, n).map(toTarget), true)}>{n}</Button>)}
          </span>
          <Button size="sm" variant="ghost" onClick={() => onPickMany([], true)}>Bỏ chọn</Button>
          {data && <span className="ml-auto text-xs">{query ? `${items.length}/${data.groups.length} nhóm khớp` : `${data.groups.length} nhóm`}</span>}
        </div>
      )}

      <div className={cn("grid gap-1.5 overflow-auto sm:grid-cols-2", isGroup ? "max-h-64" : "max-h-60 lg:grid-cols-3")}>
        {!data && !error && <div className="p-3 text-center text-muted-foreground sm:col-span-full">Đang tải trang và nhóm…</div>}
        {error && <div className="p-3 text-center text-muted-foreground sm:col-span-full">{error}</div>}
        {data && !items.length && <div className="p-3 text-center text-muted-foreground sm:col-span-full">{empty}{!!data.errors?.length && <><br /><small>{data.errors.join("; ")}</small></>}</div>}
        {items.map((x) => {
          const t = toTarget(x);
          return (
            <label key={x.id || "me"} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
              <Picture src={x.picture} name={x.name} round={!isGroup} />
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{x.name}</div><div className="text-xs text-muted-foreground">{x.sub}</div></div>
              <input type="checkbox" className="size-4 accent-primary" aria-label={x.name} checked={picked.has(targetKey(t))} onChange={(e) => onToggle(t, e.target.checked)} />
            </label>
          );
        })}
      </div>
    </div>
  );
}
