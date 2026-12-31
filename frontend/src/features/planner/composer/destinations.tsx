import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { useFields } from "@/dashboard/field-context";
import { UnassignedPages } from "@/dashboard/unassigned-pages";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { Input, Select } from "@/shared/ui/input";
import { useDestinations, type Dest } from "./use-destinations";
import { openAddChannel } from "@/dashboard/add-channel";
import { filterGroups, pickRandom } from "@/shared/lib/group-filter";
import { cn } from "@/shared/lib/utils";
import { pagesOfField } from "@/shared/lib/field";
import { Picture } from "../picture";
import { targetKey, type FbScope, type Target, type TargetType } from "../post-model";

const PAGE_SIZE = 50;
type Row = Dest & { type: TargetType; sub: string };
const nameOf = { page: "trang", profile: "trang", group: "nhóm", comment: "trang" } as const;

/**
 * Where a Facebook post goes. "page"/"comment": your profile and Pages as cards (the account that posts or comments).
 * "group": a searchable list with select-all and random pick that both act on the filtered rows only.
 */
export function DestinationPicker({ picked, onToggle, onPickMany, accountId, setAccountId, scope, fieldId }: {
  picked: Map<string, Target>; onToggle: (t: Target, on: boolean) => void; onPickMany: (ts: Target[], replace: boolean) => void;
  accountId: string; setAccountId: (id: string) => void; scope: FbScope;
  /** Lĩnh vực của bài: chỉ hiện Page thuộc lĩnh vực này. */
  fieldId: string;
}) {
  const { state } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [query, accountId, scope]); // đổi bộ lọc thì về trang đầu
  const isGroup = scope === "group";
  // Đăng vào nhóm dưới tên ai: "" = trang cá nhân. Sửa bài cũ thì mở đúng tư cách đã chọn.
  const [identity, setIdentity] = useState(() => [...picked.values()].find((t) => t.accountId === accountId && t.actAs)?.actAs ?? "");
  const actAs = isGroup ? identity : "";
  const { data, error, reload, loading } = useDestinations(accountId, actAs);
  const own = useDestinations(actAs ? accountId : "").data; // danh sách Page vẫn hiện trong lúc đang tải nhóm của Page
  const { fields, pages: known } = useFields();
  const { shown: identities, unassigned } = pagesOfField((actAs ? own?.pages : data?.pages) ?? [], known, fieldId, fields.length);
  const account = accounts.find((a) => a.id === accountId);
  useEffect(() => setQuery(""), [scope]); // a filter typed for groups must not hide Pages

  if (!accounts.length) return <div className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">Chưa có tài khoản Facebook. <Button size="sm" onClick={openAddChannel}>Thêm kênh</Button></div>;

  const profileRow: Row[] = !data || !account ? [] : [{ id: "", name: data.profile?.name || account.profileName || account.label, picture: data.profile?.picture || account.picture, type: "profile", sub: "Trang cá nhân" }];
  const pageRows: Row[] = pagesOfField(data?.pages ?? [], known, fieldId, fields.length).shown.map((x) => ({ ...x, type: "page", sub: "Trang bạn quản lý" }));
  const rows: Row[] = !data || !account ? [] : scope === "group" ? data.groups.map((x): Row => ({ ...x, type: "group", sub: "Nhóm đã tham gia" }))
    : scope === "profile" ? profileRow : scope === "page" ? pageRows : [...profileRow, ...pageRows];
  const items = filterGroups(rows, query); // lọc trên TOÀN BỘ nhóm; chỉ phần hiển thị mới chia trang
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const shown = isGroup ? items.slice(pageNo * PAGE_SIZE, (pageNo + 1) * PAGE_SIZE) : items;
  const showSearch = scope !== "profile" && (isGroup || rows.length > 6);
  const toTarget = (x: Row): Target => ({ accountId, type: x.type, targetId: x.type === "profile" ? "" : String(x.id), targetName: x.type === "profile" ? "" : x.name, picture: x.picture || "", ...(actAs ? { actAs } : {}) });
  const countFor = (id: string) => [...picked.values()].filter((t) => t.accountId === id).length;
  const otherIdentity = isGroup ? [...picked.values()].filter((t) => t.accountId === accountId && t.type === "group" && (t.actAs ?? "") !== actAs).length : 0;
  const fetchLabel = isGroup ? "Lấy nhóm" : "Tải lại";
  const notes = [...new Set(data?.errors ?? [])];
  const fetchBtn = (primary: boolean, label = fetchLabel) => (
    <Button size="sm" variant={primary ? "default" : "outline"} disabled={loading} onClick={reload} title={isGroup ? "Mở trình duyệt cuộn trang nhóm để lấy đủ — có thể mất 1–2 phút" : "Đọc lại danh sách từ Facebook"} aria-busy={loading}>
      <Icon name="refresh" size={14} className={cn(loading && "animate-spin motion-reduce:animate-none")} />{loading ? "Đang lấy…" : label}
    </Button>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {accounts.map((a) => {
          const n = countFor(a.id);
          return (
            <button key={a.id} onClick={() => { setAccountId(a.id); setQuery(""); if (a.id !== accountId) setIdentity(""); }} aria-pressed={a.id === accountId} className={cn("flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[13px] transition-colors hover:bg-muted", a.id === accountId && "border-primary bg-primary-soft")}>
              <AccountAvatar account={a} className="size-6 text-[10px]" /><span className="max-w-[220px] truncate">{a.profileName || a.label}</span>
              {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{n}</span>}
            </button>
          );
        })}
      </div>

      {isGroup && (
        <label className="flex flex-wrap items-center gap-2 text-[13px]">Đăng với tư cách
          <Select className="w-auto max-w-full" value={identity} onChange={(e) => setIdentity(e.target.value)}>
            <option value="">Trang cá nhân</option>
            {identities.map((x) => <option key={x.id} value={x.id}>Page · {x.name}</option>)}
            {identity && !identities.some((x) => x.id === identity) && <option value={identity}>Page {identity}</option>}
          </Select>
        </label>
      )}
      {scope !== "profile" && <UnassignedPages count={unassigned} />}
      {otherIdentity > 0 && <Alert className="my-0">{otherIdentity} nhóm đã chọn sẽ đăng bằng tư cách khác với đang xem.</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        {showSearch && (
          <div className="relative min-w-[180px] max-w-sm flex-1">
            <Icon name="find" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={`Tìm ${nameOf[scope]}`} className="h-9 pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Tìm ${nameOf[scope]}…`} />
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {isGroup && data && <span className="text-xs text-muted-foreground" aria-live="polite">{query ? `${items.length}/${data.groups.length} nhóm khớp` : `${data.groups.length} nhóm`}</span>}
          {!(isGroup && data && !data.groups.length) && fetchBtn(false)}
        </div>
      </div>

      {isGroup && !!rows.length && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-muted px-2 py-1.5 text-[13px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Button size="sm" variant="ghost" disabled={!items.length} onClick={() => onPickMany(items.map(toTarget), false)}>{query ? "Chọn hết kết quả lọc" : "Chọn hết"}</Button>
            <Button size="sm" variant="ghost" onClick={() => onPickMany([], true)}>Bỏ chọn</Button>
          </span>
          <span role="group" aria-label="Bốc ngẫu nhiên trong kết quả lọc" className="flex items-center gap-1">
            <span>Ngẫu nhiên{query && ` trong ${items.length} nhóm lọc`}:</span>
            {[10, 20, 50, 100].map((n) => <Button key={n} size="sm" variant="outline" className="min-w-9 px-2" disabled={!items.length} title={`Bốc ${Math.min(n, items.length)} nhóm trong kết quả lọc, thay lựa chọn hiện có`} onClick={() => onPickMany(pickRandom(items, n).map(toTarget), true)}>{n}</Button>)}
          </span>
          <span className="ml-auto font-medium text-foreground">{countFor(accountId)} đã chọn</span>
        </div>
      )}

      {error && <Alert variant="error" className="my-0">{error}</Alert>}
      {!!notes.length && !error && <Alert className="my-0">{notes.join("; ")}</Alert>}

      <div className={cn("grid grid-cols-1 gap-1.5 overflow-auto sm:grid-cols-2", isGroup ? "max-h-72" : "max-h-60 lg:grid-cols-3")}>
        {loading && Array.from({ length: isGroup ? 6 : 3 }, (_, i) => <div key={i} className="h-[50px] animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />)}
        {shown.map((x) => {
          const t = toTarget(x);
          return (
            <label key={x.id || "me"} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
              <Picture src={x.picture} name={x.name} round={!isGroup} />
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{x.name}</div><div className="text-xs text-muted-foreground">{x.sub}</div></div>
              <input type="checkbox" className="size-4 accent-primary" aria-label={x.name} checked={picked.has(targetKey(t)) && (picked.get(targetKey(t))?.actAs ?? "") === actAs} onChange={(e) => onToggle(t, e.target.checked)} />
            </label>
          );
        })}
      </div>

      {isGroup && pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-[13px] text-muted-foreground">
          <Button size="sm" variant="outline" disabled={pageNo === 0} onClick={() => setPage(pageNo - 1)}>Trước</Button>
          <span aria-live="polite">Trang {pageNo + 1}/{pages} · {pageNo * PAGE_SIZE + 1}–{Math.min(items.length, (pageNo + 1) * PAGE_SIZE)} trong {items.length} nhóm</span>
          <Button size="sm" variant="outline" disabled={pageNo >= pages - 1} onClick={() => setPage(pageNo + 1)}>Sau</Button>
        </div>
      )}

      {data && !items.length && (query
        ? <div className="py-4 text-center text-muted-foreground">Không có kết quả cho “{query}”.</div>
        : <div className="grid justify-items-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><Icon name={isGroup ? "users" : "facebook"} size={20} /></span>
            <div className="font-medium">{isGroup ? "Chưa có danh sách nhóm" : data.pages.length ? "Lĩnh vực này chưa có Page nào" : "Tài khoản này chưa quản lý trang nào"}</div>
            {isGroup && <p className="max-w-sm text-[13px] text-muted-foreground">Lấy các nhóm {actAs ? "Page này" : "tài khoản này"} đã tham gia từ Facebook, sau đó chọn nhóm cần đăng.</p>}
            {isGroup && fetchBtn(true, "Lấy danh sách nhóm")}
          </div>)}
    </div>
  );
}
