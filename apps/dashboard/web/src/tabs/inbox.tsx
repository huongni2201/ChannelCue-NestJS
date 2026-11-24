import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useArmed } from "@/components/action-button";

const PLATFORM: Record<string, string> = { facebook: "Facebook", zalo: "Zalo" };
const STATUS: Record<string, string> = { new: "Mới", read: "Đã xem", replied: "Đã trả lời", ignored: "Bỏ qua" };
const FILTERS: [string, string][] = [["", "Tất cả"], ["new", "Mới"], ["replied", "Đã trả lời"], ["read", "Đã xem"]];
const POLL_MS = 60_000;
const time = (t?: string) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

interface InboxAccount { id: string; label: string; platform: string; live?: string; lastPollAt?: string; nextAt?: string; error?: string }
interface InboxItem {
  id: string; accountId: string; platform: string; kind: "comment" | "message"; status: string; author?: string; at?: string;
  text: string; url?: string; suggestion?: string; reply?: { at: string; text: string };
}
interface InboxData { items: InboxItem[]; accounts: InboxAccount[] }

export const InboxMessages = () => <InboxTab kind="message" />;
export const InboxComments = () => <InboxTab kind="comment" />;

function InboxTab({ kind }: { kind: "message" | "comment" }) {
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<InboxData | null>(null);

  const load = useCallback(async () => {
    setData(await api<InboxData>("GET", "/api/inbox" + (filter ? `?status=${filter}` : "")));
  }, [filter]);
  const loadSafe = useCallback(() => load().catch((e) => toast(e.message)), [load]);
  useEffect(() => { void loadSafe(); const t = setInterval(() => load().catch(() => {}), POLL_MS); return () => clearInterval(t); }, [load, loadSafe]);

  const refreshAccount = async (id: string) => {
    try {
      toast("Đang quét… có thể mất 1–2 phút");
      const r = await api<{ note?: string; added: number }>("POST", `/api/inbox/refresh/${id}`);
      toast(r.note ?? `Xong: ${r.added} tin mới`);
      await load();
    } catch (e) { toast((e as Error).message); }
  };

  const items = data?.items.filter((it) => (it.kind === "comment") === (kind === "comment")) ?? [];
  return (
    <div>
      <p className="mb-2 text-muted-foreground">
        {kind === "comment" ? "Bình luận mới trên các bài app đã đăng." : "Tin nhắn Zalo/Messenger của khách."} Mỗi tài khoản được quét tối đa 10 phút/lần. Trả lời chỉ gửi khi bạn bấm, và tính vào giới hạn bình luận/ngày của Trợ lý AI.
      </p>
      <div className="mb-3 grid gap-2">
        {data?.accounts.map((a) => (
          <Card key={a.id} className="flex items-center justify-between gap-3">
            <div>
              <strong>{a.label}</strong> <Badge>{PLATFORM[a.platform]}</Badge>{a.live && <> <Badge variant="info">{a.live}</Badge></>}
              <div className="text-muted-foreground">Quét lần cuối: {time(a.lastPollAt)} · lần tới: {time(a.nextAt)}</div>
              {a.error && <div className="text-destructive">{a.error}</div>}
            </div>
            <Button size="sm" onClick={() => refreshAccount(a.id)}>Làm mới</Button>
          </Card>
        ))}
        {data?.accounts.length === 0 && <div className="text-muted-foreground">Chưa có tài khoản Facebook/Zalo.</div>}
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={cn("rounded-full bg-muted px-3 py-1 text-[13px]", k === filter && "bg-primary-soft font-semibold text-accent")}>{label}</button>
        ))}
      </div>
      <div className="grid gap-2.5">
        {data && items.length === 0 && <div className="py-6 text-center text-muted-foreground">Chưa có tin nào.</div>}
        {items.map((it) => <ItemCard key={it.id} item={it} accountLabel={data?.accounts.find((a) => a.id === it.accountId)?.label || it.accountId} onChange={loadSafe} />)}
      </div>
    </div>
  );
}

function ItemCard({ item: it, accountLabel, onChange }: { item: InboxItem; accountLabel: string; onChange: () => void }) {
  const [draft, setDraft] = useState(it.suggestion ?? "");
  const [armed, setArmed] = useArmed(); // sending needs a second click
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, reload = true) => {
    setBusy(true);
    try { await fn(); if (reload) onChange(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const suggest = () => run(async () => { setDraft((await api<InboxItem>("POST", `/api/inbox/${it.id}/suggest`)).suggestion || ""); }, false);
  const send = () => {
    if (!draft.trim()) return toast("Nội dung trả lời đang trống");
    if (!armed) return setArmed(true);
    return run(async () => { await api("POST", `/api/inbox/${it.id}/reply`, { text: draft.trim() }); toast("Đã gửi trả lời"); });
  };
  const mark = (status: string) => run(() => api("PATCH", `/api/inbox/${it.id}`, { status }));

  return (
    <Card className={cn("grid gap-2", it.status === "new" && "border-primary")}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{PLATFORM[it.platform]} · {it.kind === "comment" ? "Bình luận" : "Tin nhắn"}</Badge>
        <strong>{it.author || "Ẩn danh"}</strong>
        <span className="text-muted-foreground">→ {accountLabel} · {time(it.at)}</span>
        <Badge variant={it.status === "replied" ? "ok" : it.status === "new" ? "info" : "default"}>{STATUS[it.status] || it.status}</Badge>
        {it.url && <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-primary">Mở</a>}
      </div>
      <div className="whitespace-pre-wrap break-words">{it.text}</div>
      {it.reply ? (
        <div className="text-success">✓ Đã gửi lúc {time(it.reply.at)}: “{it.reply.text}”</div>
      ) : (
        <div className="grid gap-2">
          <Textarea rows={2} className="min-h-0" value={draft} onChange={(e) => { setDraft(e.target.value); setArmed(false); }} placeholder="Viết câu trả lời…" />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" disabled={busy} onClick={suggest}>✦ AI gợi ý</Button>
            <Button size="sm" variant="default" disabled={busy} onClick={send}>{armed ? "Bấm lần nữa để gửi" : "Gửi trả lời"}</Button>
            {it.status === "new" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => mark("read")}>Đánh dấu đã xem</Button>}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => mark("ignored")}>Bỏ qua</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
