import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { AccountAvatar } from "@/components/account-avatar";
import { Button } from "@/components/ui/button";
import { Card, cardClass } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useArmed } from "@/components/action-button";

const REACTS: [string, string][] = [["", "Không thả"], ["like", "👍 Thích"], ["love", "❤️ Yêu thích"], ["care", "🥰 Thương thương"], ["haha", "😆 Haha"], ["wow", "😮 Wow"], ["sad", "😢 Buồn"], ["angry", "😡 Phẫn nộ"]];
const ITEM_LABEL: Record<string, string> = { pending: "Chờ", running: "Đang làm", ok: "Xong", dry: "Chạy thử", failed: "Lỗi" };
const ITEM_COLOR: Record<string, string> = { ok: "text-success", failed: "text-destructive", dry: "text-primary", running: "text-warning" };
const JOB_LABEL: Record<string, string> = { queued: "Trong hàng chờ", running: "Đang chạy", done: "Hoàn tất", stopped: "Đã dừng" };
const JOB_PILL: Record<string, string> = { queued: "bg-warning-soft text-warning", running: "bg-warning-soft text-warning", done: "bg-primary-soft text-success", stopped: "bg-muted text-muted-foreground" };
const POLL_MS = 5000;

interface Item { accountId: string; url: string; status: string; error?: string; already?: boolean; text?: string; shot?: string }
interface Job { id: string; status: string; createdAt: string; reaction: string; comments: string[]; urls: string[]; accountIds: string[]; dryRun?: boolean; items: Item[] }

const isActive = (j: Job) => j.status === "queued" || j.status === "running";

export function EngageTab() {
  const { state } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [urls, setUrls] = useState("");
  const [comments, setComments] = useState("");
  const [reaction, setReaction] = useState("like");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState<Job[] | null>(null);

  // A single Facebook account is preselected, as before.
  useEffect(() => { if (accounts.length === 1) setPicked(new Set([accounts[0].id])); }, [accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadJobs = useCallback(async () => {
    try { setJobs(await api<Job[]>("GET", "/api/engage")); } catch (e) { toast((e as Error).message); }
  }, []);
  useEffect(() => { void loadJobs(); }, [loadJobs]);
  // Poll only while something is still queued/running; stops on unmount.
  useEffect(() => {
    if (!jobs?.some(isActive)) return;
    const t = setTimeout(loadJobs, POLL_MS);
    return () => clearTimeout(t);
  }, [jobs, loadJobs]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", "/api/engage", { urls, comments, reaction, accountIds: [...picked], dryRun: false, confirmLive: true });
      toast("Đã đưa vào hàng chờ, theo dõi tiến độ bên dưới");
      setUrls("");
      void loadJobs();
    } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  };

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  return (
    <div>
      <p className="mb-4 max-w-[62ch] text-muted-foreground">Thả cảm xúc và bình luận vào một loạt bài bằng nhiều tài khoản. Dán link bài, chọn việc cần làm, chọn tài khoản.</p>
      <form onSubmit={submit} className={cn(cardClass, "grid gap-6 p-5 md:grid-cols-[3fr_2fr]")}>
        <div className="flex flex-col gap-2">
          <label className="mt-1.5 text-[13px] font-semibold">Link bài viết <span className="font-normal text-muted-foreground">mỗi dòng một link</span></label>
          <Textarea rows={5} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://www.facebook.com/groups/…/posts/…" />
          <label className="mt-1.5 text-[13px] font-semibold">Cảm xúc</label>
          <div className="flex flex-wrap gap-1.5">
            {REACTS.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setReaction(k)} className={cn("rounded-full border bg-card px-3 py-1.5 text-[13px]", k === reaction && "border-primary bg-primary-soft font-semibold text-accent")}>{label}</button>
            ))}
          </div>
          <label className="mt-1.5 text-[13px] font-semibold">Bình luận <span className="font-normal text-muted-foreground">mỗi dòng một mẫu, chọn ngẫu nhiên; hỗ trợ {"{chào|hi}"}. Để trống nếu chỉ thả cảm xúc</span></label>
          <Textarea rows={3} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="{Hay quá|Cảm ơn bạn} đã chia sẻ!" />
        </div>
        <div className="flex flex-col gap-2">
          <label className="mt-1.5 text-[13px] font-semibold">Tài khoản thực hiện</label>
          <div className="grid max-h-[220px] gap-1.5 overflow-auto">
            {accounts.map((a) => (
              <label key={a.id} className={cn("flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] border p-2", picked.has(a.id) && "border-primary bg-primary-soft")}>
                <input type="checkbox" className="size-4 flex-none accent-primary" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
                <AccountAvatar account={a} className="size-7 text-xs" />
                <span className="min-w-0 truncate">{a.profileName || a.label || a.id}</span>
              </label>
            ))}
            {!accounts.length && <div className="text-muted-foreground">Chưa có tài khoản Facebook.</div>}
          </div>
          <p className="m-0 text-xs text-muted-foreground">Mỗi lượt cách nhau 20–45 giây để giống người thật. Tối đa 100 lượt mỗi lần.</p>
          <Button type="submit" variant="default" disabled={busy}>Bắt đầu tương tác</Button>
        </div>
      </form>

      <h3 className="mb-3 mt-7 text-[15px] font-semibold">Lịch sử</h3>
      <div className="grid gap-3.5">
        {jobs?.length === 0 && <div className="py-6 text-center text-muted-foreground">Chưa có lượt tương tác nào.</div>}
        {jobs?.map((j) => <JobCard key={j.id} job={j} accounts={state?.accounts ?? []} onChange={loadJobs} />)}
      </div>
    </div>
  );
}

function JobCard({ job: j, accounts, onChange }: { job: Job; accounts: { id: string; profileName?: string; label: string }[]; onChange: () => void }) {
  const [armed, setArmed] = useArmed();
  const count = (s: string) => j.items.filter((x) => x.status === s).length;
  const done = j.items.length - count("pending") - count("running");
  const reactLabel = j.reaction ? REACTS.find((r) => r[0] === j.reaction)?.[1] : "";
  const title = [reactLabel, j.comments.length ? `💬 ${j.comments.length} mẫu bình luận` : ""].filter(Boolean).join(" + ");

  const act = async () => {
    try {
      if (isActive(j)) await api("POST", `/api/engage/${j.id}/stop`);
      else if (!armed) return setArmed(true); // delete needs a second click
      else await api("DELETE", `/api/engage/${j.id}`);
      onChange();
    } catch (e) { toast((e as Error).message); }
  };

  return (
    <Card className="grid gap-2.5 p-4">
      <header className="flex items-center gap-3">
        <div>
          <strong>{title}</strong>
          <div className="text-xs text-muted-foreground">{new Date(j.createdAt).toLocaleString("vi-VN")} · {j.urls.length} bài × {j.accountIds.length} tài khoản{j.dryRun ? " · chạy thử" : ""}</div>
        </div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", JOB_PILL[j.status])}>{JOB_LABEL[j.status] || j.status}</span>
      </header>
      <div className="h-1.5 overflow-hidden rounded-[3px] bg-muted"><i className="block h-full bg-primary transition-[width] duration-500" style={{ width: `${(done / j.items.length) * 100}%` }} /></div>
      <div className="text-xs text-muted-foreground">{done}/{j.items.length} lượt · {count("ok")} xong · {count("dry")} thử · {count("failed")} lỗi</div>
      <div className="grid max-h-60 gap-1 overflow-auto text-xs">
        {j.items.map((it, i) => {
          const a = accounts.find((x) => x.id === it.accountId);
          const extra = [it.error, it.already && "Đã thả cảm xúc từ trước.", !it.error && it.text && `“${it.text}”`].filter(Boolean).join(" ");
          return (
            <div key={i} className="grid grid-cols-[78px_140px_1fr] gap-x-2.5 gap-y-0.5 rounded-lg bg-muted px-2 py-1.5 max-sm:grid-cols-[70px_1fr]">
              <span className={cn("font-semibold", ITEM_COLOR[it.status])}>{ITEM_LABEL[it.status] || it.status}</span>
              <span className="truncate">{a?.profileName || a?.label || it.accountId}</span>
              <a href={it.url} target="_blank" rel="noreferrer" className="truncate text-primary max-sm:col-span-full">{it.url.replace(/^https?:\/\/(www\.)?facebook\.com/, "")}</a>
              {(extra || it.shot) && <span className="col-span-full break-words">{extra}{it.shot && <> <a href={`/${it.shot}`} target="_blank" rel="noreferrer" className="text-primary">ảnh</a></>}</span>}
            </div>
          );
        })}
      </div>
      <footer className="flex justify-end">
        {isActive(j)
          ? <Button size="sm" onClick={act}>Dừng</Button>
          : <Button size="sm" variant="ghost" className="text-destructive" onClick={act}>{armed ? "Bấm lần nữa" : "Xoá"}</Button>}
      </footer>
    </Card>
  );
}
