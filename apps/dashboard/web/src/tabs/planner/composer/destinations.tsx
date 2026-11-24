import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { AccountAvatar } from "@/components/account-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { openAddChannel } from "@/lib/add-channel";
import { cn } from "@/lib/utils";
import { Picture } from "../picture";
import { targetKey, type Target, type TargetType } from "../post-model";

interface Dest { id: string; name: string; picture?: string }
export interface Destinations { profile?: Dest; pages: Dest[]; groups: Dest[]; instagram: Dest[]; errors?: string[] }

// Destinations per account are slow to read (live Facebook), so they are cached for the session.
const cache = new Map<string, Destinations>();
const SUB: Record<string, string> = { page: "Trang bạn quản lý", group: "Nhóm đã tham gia", instagram: "Instagram" };

export function useDestinations(accountId: string) {
  const [data, setData] = useState<Destinations | null>(cache.get(accountId) ?? null);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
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

/** Pick where a post goes: choose an account, then its profile / pages / groups / Instagram. */
export function DestinationPicker({ picked, onToggle, accountId, setAccountId }: { picked: Map<string, Target>; onToggle: (t: Target, on: boolean) => void; accountId: string; setAccountId: (id: string) => void }) {
  const { state } = useApp();
  const accounts = state?.accounts ?? [];
  const [tab, setTab] = useState<TargetType>("profile");
  const [query, setQuery] = useState("");
  const { data, error, reload } = useDestinations(accountId);
  const account = accounts.find((a) => a.id === accountId);

  if (!accounts.length) return <div className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">Chưa có kênh nào. <Button size="sm" onClick={openAddChannel}>Thêm kênh</Button></div>;

  const isFb = account?.platform === "facebook";
  const tabs: [TargetType, string, number | undefined][] = isFb
    ? [["profile", "Cá nhân", 1], ["page", "Trang", data?.pages.length], ["group", "Nhóm", data?.groups.length], ["instagram", "Instagram", data?.instagram.length]]
    : [["profile", "Tài khoản", 1]];
  const current = tabs.some(([v]) => v === tab) ? tab : "profile";
  const countFor = (id: string) => [...picked.values()].filter((t) => t.accountId === id).length;

  let items: (Dest & { sub: string })[] = [];
  if (data && account) {
    items = current === "profile"
      ? [{ id: data.profile?.id || "", name: data.profile?.name || account.profileName || account.label, picture: data.profile?.picture || account.picture, sub: "Dòng thời gian của bạn" }]
      : (current === "page" ? data.pages : current === "group" ? data.groups : data.instagram).map((x) => ({ ...x, sub: SUB[current] }));
    const q = query.toLowerCase();
    if (q && current !== "profile") items = items.filter((x) => x.name.toLowerCase().includes(q));
  }
  const empty = current === "instagram" ? "Chưa thấy tài khoản Instagram nào liên kết với các trang của bạn." : query ? "Không có kết quả." : current === "page" ? "Tài khoản này chưa quản lý trang nào." : "Chưa tải được danh sách nhóm. Bấm ↻ để tải lại.";

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {accounts.map((a) => {
          const n = countFor(a.id);
          return (
            <button key={a.id} onClick={() => { setAccountId(a.id); setQuery(""); }} className={cn("flex items-center gap-2 rounded-xl border px-2 py-1 text-[13px]", a.id === accountId && "border-primary bg-primary-soft")}>
              <AccountAvatar account={a} className="size-6 text-[10px]" /><span className="max-w-[110px] truncate">{a.profileName || a.label}</span>
              {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{n}</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {tabs.map(([v, label, count]) => (
          <button key={v} onClick={() => { setTab(v); setQuery(""); }} className={cn("rounded-full px-3 py-1 text-[13px] text-muted-foreground", v === current && "bg-primary-soft font-medium text-accent")}>
            {label}{v !== "profile" && count != null && <span className="ml-1 text-xs">{count}</span>}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1">
          {(current === "page" || current === "group") && <Input className="h-8 w-40" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Tìm ${current === "page" ? "trang" : "nhóm"}…`} />}
          {isFb && <Button size="sm" variant="ghost" title="Tải lại từ Facebook" onClick={reload}>↻</Button>}
        </div>
      </div>
      <div className="grid max-h-52 gap-1 overflow-auto">
        {!data && !error && <div className="p-3 text-center text-muted-foreground">Đang tải trang và nhóm…</div>}
        {error && <div className="p-3 text-center text-muted-foreground">{error}</div>}
        {data && !items.length && <div className="p-3 text-center text-muted-foreground">{empty}{!!data.errors?.length && <><br /><small>{data.errors.join("; ")}</small></>}</div>}
        {items.map((x) => {
          const t: Target = { accountId, type: current, targetId: current === "profile" ? "" : String(x.id), targetName: current === "profile" ? "" : x.name, picture: x.picture || "" };
          return (
            <label key={x.id || "me"} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-2 py-1.5 has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="checkbox" className="accent-primary" checked={picked.has(targetKey(t))} onChange={(e) => onToggle(t, e.target.checked)} />
              <Picture src={x.picture} name={x.name} round={current !== "group"} />
              <div className="min-w-0"><div className="truncate font-medium">{x.name}</div><div className="text-xs text-muted-foreground">{x.sub}</div></div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
