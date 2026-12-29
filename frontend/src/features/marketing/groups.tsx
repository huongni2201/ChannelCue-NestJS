import { useState } from "react";
import { toast } from "@/shared/ui/toast";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { BrowserRun } from "./browser-run";
import { GroupPicker, accountSelect, act, LoadError, Seg, Stats, TopLine, fmt, lines, useAccountName, useFbAccounts, usePolled, type PickedGroup } from "./shared";

interface GroupHit { id: string; name: string; url: string; meta?: string; joined?: boolean; joinState?: string; joinError?: string; approval?: string }
interface PostHit { group: string; author?: string; phone?: string; text: string; hit: string[]; url: string }
interface ScanJob { id: string; kind: "search" | "scan"; q: string; at: string; accountId: string; status: string; error?: string; errors?: string[]; groups?: unknown[]; progress?: number; items: (GroupHit & PostHit)[] }
type View = "search" | "scan" | "run";

const JOIN_TAG: Record<string, [string, string]> = { joined: ["ok", "đã tham gia"], pending: ["warn", "chờ admin duyệt"], questions: ["warn", "cần trả lời câu hỏi"], queued: ["default", "đang xin vào…"], failed: ["error", "lỗi"], open: ["default", "có nút tham gia (thử)"] };
const canJoin = (g: GroupHit) => !g.joined && !["pending", "queued", "joined"].includes(g.joinState ?? "");

export function GroupsTab() {
  const { data: jobs, error, reload } = usePolled<ScanJob[]>("/api/mk/groupscans");
  const [view, setView] = useState<View>("search");
  const fbs = useFbAccounts();
  if (error && !jobs) return <LoadError message={error} retry={reload} />;
  if (!jobs) return null;

  const searches = jobs.filter((j) => j.kind === "search"), scans = jobs.filter((j) => j.kind === "scan");
  const hits = scans.reduce((n, j) => n + j.items.length, 0);
  return (
    <div className="grid gap-3.5">
      <TopLine desc="Tìm nhóm mới theo từ khoá, hoặc đọc bài mới trong các nhóm bạn đã vào để bắt người đang hỏi mua (“cần mua”, “báo giá”…)." />
      <Stats items={[["Lượt tìm nhóm", searches.length], ["Nhóm tìm được", searches.reduce((n, j) => n + j.items.length, 0)], ["Bài khớp từ khoá", hits, hits ? "warn" : ""]]} />
      <div><Seg value={view} onChange={setView} options={[["search", "Săn nhóm"], ["scan", "Quét bài theo từ khoá"], ["run", "Quét & úp bài"]]} /></div>
      {view === "run" ? <BrowserRun fbs={fbs} /> : (
        <>
          <Card>{!fbs.length ? <div className="text-muted-foreground">Cần thêm một tài khoản Facebook trước.</div>
            : view === "search" ? <SearchForm fbs={fbs} onStarted={reload} /> : <ScanForm fbs={fbs} onStarted={reload} />}</Card>
          {(view === "search" ? searches : scans).slice(0, 8).map((j) => <JobCard key={j.id} job={j} onJoined={reload} />)}
        </>
      )}
    </div>
  );
}

function SearchForm({ fbs, onStarted }: { fbs: { id: string; label: string }[]; onStarted: () => void }) {
  const [q, setQ] = useState("");
  const [accountId, setAccountId] = useState(fbs[0].id);
  const go = async () => { if (await act(() => api("POST", "/api/mk/groupsearch", { accountId, q }), "Đang tìm, mất khoảng 30–60 giây")) onStarted(); };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Từ khoá nhóm" className="mt-0 min-w-[200px] flex-1"><Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void go(); }} placeholder="VD: mua bán đồ cũ Hà Nội" /></Field>
      <Field label="Tài khoản" className="mt-0"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accountSelect(fbs)}</Select></Field>
      <Button variant="default" size="sm" onClick={go}>Tìm nhóm</Button>
    </div>
  );
}

function ScanForm({ fbs, onStarted }: { fbs: { id: string; label: string }[]; onStarted: () => void }) {
  const [accountId, setAccountId] = useState(fbs[0].id);
  const [keywords, setKeywords] = useState("cần mua\nbáo giá\nai bán");
  const [picked, setPicked] = useState(new Map<string, PickedGroup>());
  const go = async () => { if (await act(() => api("POST", "/api/mk/keywordscan", { accountId, groups: [...picked.values()], keywords: lines(keywords) }), "Đang quét ngầm, mỗi nhóm mất khoảng 30 giây")) onStarted(); };
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tài khoản" className="mt-0"><Select value={accountId} onChange={(e) => { setAccountId(e.target.value); setPicked(new Map()); }}>{accountSelect(fbs)}</Select></Field>
        <Field label="Từ khoá (mỗi dòng một từ, không phân biệt dấu)" className="mt-0"><Textarea rows={2} className="min-h-0" value={keywords} onChange={(e) => setKeywords(e.target.value)} /></Field>
      </div>
      <GroupPicker accountId={accountId} picked={picked} onChange={setPicked} label="Nhóm sẽ quét (tối đa 20)" />
      <div className="mt-3 flex justify-end"><Button variant="default" size="sm" onClick={go}>Quét bài</Button></div>
    </div>
  );
}

function JobCard({ job: j, onJoined }: { job: ScanJob; onJoined: () => void }) {
  const accountName = useAccountName();
  const [picked, setPicked] = useState(new Set<string>());
  const joinable = j.items.filter(canJoin);
  const join = async (groups: { id: string; url: string }[]) => {
    const r = await act(() => api<{ queued: number }>("POST", "/api/mk/groups/join", { accountId: j.accountId, groups }));
    if (r) { toast(`Đã xếp lịch xin vào ${r.queued}/${groups.length} nhóm${r.queued < groups.length ? " (giới hạn mỗi ngày)" : ""}, chạy ngầm`); setPicked(new Set()); onJoined(); }
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });

  return (
    <Card className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <b>{j.q}</b><span className="text-muted-foreground">{fmt(j.at)} · {accountName(j.accountId)}{j.groups ? ` · ${j.groups.length} nhóm` : ""}</span>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", j.status === "running" ? "bg-warning-soft text-warning" : j.status === "failed" ? "bg-destructive-soft text-destructive" : "bg-primary-soft text-success")}>
          {j.status === "running" ? `đang chạy${j.groups ? ` ${j.progress}/${j.groups.length}` : ""}` : j.status === "failed" ? "lỗi" : `${j.items.length} kết quả`}
        </span>
      </div>
      {j.error && <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">{j.error}</div>}
      {!!j.errors?.length && <div className="text-muted-foreground">{j.errors.map((e, i) => <div key={i}>{e}</div>)}</div>}
      {j.kind === "search" ? (
        j.items.length > 0 && (
          <>
            {joinable.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-primary" checked={picked.size === joinable.length} onChange={(e) => setPicked(e.target.checked ? new Set(joinable.map((g) => g.id)) : new Set())} /> Chọn tất cả nhóm chưa vào</label>
                <span className="text-muted-foreground">Mỗi tài khoản tối đa 10 nhóm/ngày, cách nhau ~1 phút</span>
                <Button size="sm" variant="default" disabled={!picked.size} onClick={() => join(joinable.filter((g) => picked.has(g.id)).map((g) => ({ id: g.id, url: g.url })))}>{picked.size ? `Tham gia ${picked.size} nhóm đã chọn` : "Tham gia nhóm đã chọn"}</Button>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">{j.items.map((g) => <GroupCard key={g.id} g={g} checked={picked.has(g.id)} onToggle={() => toggle(g.id)} onJoin={() => join([{ id: g.id, url: g.url }])} />)}</div>
          </>
        )
      ) : j.items.length ? (
        <div className="overflow-auto"><Table>
          <thead><tr><Th>Nhóm</Th><Th>Người đăng</Th><Th>Nội dung</Th><Th>Từ khớp</Th><Th /></tr></thead>
          <tbody>{j.items.map((p, i) => (
            <tr key={i}>
              <Td>{p.group}</Td>
              <Td>{p.author}{p.phone && <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground"><Icon name="phone" size={12} />{p.phone}</div>}</Td>
              <Td className="max-w-[420px] whitespace-pre-wrap break-words">{p.text}</Td>
              <Td>{p.hit.map((h) => <span key={h} className="mr-1 rounded-full bg-muted px-2 py-0.5 text-xs">{h}</span>)}</Td>
              <Td><a className="text-primary" href={p.url} target="_blank" rel="noopener noreferrer">mở bài</a></Td>
            </tr>
          ))}</tbody>
        </Table></div>
      ) : j.status === "done" && <div className="text-muted-foreground">Không có bài nào khớp.</div>}
    </Card>
  );
}

function GroupCard({ g, checked, onToggle, onJoin }: { g: GroupHit; checked: boolean; onToggle: () => void; onJoin: () => void }) {
  const [busy, setBusy] = useState(false);
  const [variant, label] = JOIN_TAG[g.joined ? "joined" : g.joinState ?? ""] ?? ["default", "chưa tham gia"];
  return (
    <div className="grid gap-1 rounded-xl border p-2.5">
      <div className="flex items-center gap-2">
        {canJoin(g) && <input type="checkbox" className="accent-primary" checked={checked} aria-label="Chọn nhóm" onChange={onToggle} />}
        <a className="min-w-0 truncate" href={g.url} target="_blank" rel="noopener noreferrer"><b>{g.name}</b></a>
      </div>
      <span className="text-muted-foreground">{g.meta}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={variant as "ok" | "warn" | "error" | "default"} title={g.joinError}>{label}</Badge>
        {g.approval === "required" && <Badge variant="warn">bài cần duyệt</Badge>}
        {canJoin(g) && <Button size="sm" disabled={busy} onClick={() => { setBusy(true); onJoin(); }}>Tham gia</Button>}
      </div>
      {g.joinError && <div className="text-xs text-muted-foreground">{g.joinError}</div>}
    </div>
  );
}

