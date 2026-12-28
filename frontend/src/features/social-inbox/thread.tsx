import { Fragment, useEffect, useRef, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { useArmed } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { clock, clockTime, dayLabel, platformOf, toMs, type InboxItem, type Thread } from "./model";

export function Avatar({ name, platform, size = 44 }: { name: string; platform: string; size?: number }) {
  const p = platformOf(platform);
  return (
    <span className="relative grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ background: p.color, width: size, height: size, fontSize: size * 0.4 }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
      {size >= 40 && <i title={p.name} className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full border-2 border-card text-[10px] font-bold not-italic" style={{ background: p.color }}>{p.name.charAt(0)}</i>}
    </span>
  );
}

/** One chat bubble: a customer message (left) or our reply (right). */
interface Bubble { id: string; side: "left" | "right"; text: string; at: number; item: InboxItem }

const toBubbles = (items: InboxItem[]): Bubble[] =>
  items.flatMap((it) => [
    { id: it.id, side: "left" as const, text: it.text, at: toMs(it.at), item: it },
    ...(it.reply ? [{ id: it.id + ":reply", side: "right" as const, text: it.reply.text, at: toMs(it.reply.at), item: it }] : []),
  ]).sort((a, b) => a.at - b.at);

interface Props { thread: Thread; accountLabel: string; onBack: () => void; onChange: () => void }

export function ThreadView({ thread, accountLabel, onBack, onChange }: Props) {
  const bubbles = toBubbles(thread.items);
  const p = platformOf(thread.platform);
  const target = [...thread.items].reverse().find((it) => !it.reply && it.status !== "ignored"); // the message our reply answers
  const link = [...thread.items].reverse().find((it) => it.url)?.url;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [thread.key, bubbles.length]);

  const markRead = async () => {
    try { await Promise.all(thread.items.filter((it) => it.status === "new").map((it) => api("PATCH", `/api/inbox/${it.id}`, { status: "read" }))); onChange(); }
    catch (e) { toast((e as Error).message); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Button size="sm" variant="ghost" className="lg:hidden" aria-label="Quay lại danh sách" onClick={onBack}>←</Button>
        <Avatar name={thread.author} platform={thread.platform} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{thread.author}</div>
          <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <i className="size-2 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="truncate">{p.name} · {thread.last.kind === "comment" ? "Bình luận" : "Tin nhắn"} → {accountLabel}</span>
          </div>
        </div>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="text-[13px] text-primary">Mở trên {p.name}</a>}
        {thread.unread > 0 && <Button size="sm" onClick={markRead}><Icon name="check" size={16} />Đã xem ({thread.unread})</Button>}
      </header>

      <div ref={scroller} aria-live="polite" className="flex flex-1 flex-col overflow-auto bg-background p-4">
        {bubbles.map((b, i) => {
          const prev = bubbles[i - 1], next = bubbles[i + 1];
          const sameDay = (o?: Bubble) => !!o && new Date(o.at).toDateString() === new Date(b.at).toDateString();
          const newDay = !sameDay(prev);
          const first = newDay || prev.side !== b.side;
          const last = !sameDay(next) || next.side !== b.side;
          const left = b.side === "left";
          return (
            <Fragment key={b.id}>
              {newDay && <div className="my-3 self-center rounded-full bg-muted px-3 py-0.5 text-[11px] text-muted-foreground">{dayLabel(b.at)}</div>}
              <div className={cn("flex max-w-[min(560px,85%)] items-end gap-2", first && !newDay ? "mt-3" : !first && "mt-0.5", left ? "self-start" : "self-end")}>
                {left && (last ? <Avatar name={thread.author} platform={thread.platform} size={28} /> : <span className="w-7 shrink-0" />)}
                <div className={cn("min-w-0", !left && "text-right")}>
                  <div className={cn("inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm",
                    left ? "border bg-card" : "bg-primary text-primary-foreground", last && (left ? "rounded-bl-[4px]" : "rounded-br-[4px]"))}>{b.text}</div>
                  {(last || (left && b.item.author !== next?.item.author)) && <div className="mt-0.5 px-1 text-[11px] text-muted-foreground" title={clock(b.at)}>{left ? (b.item.author && b.item.author !== thread.author ? `${b.item.author} · ` : "") : "Bạn · "}{clockTime(b.at)}{left && b.item.status === "new" ? " · Mới" : ""}{left && b.item.status === "ignored" ? " · Đã bỏ qua" : ""}</div>}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>

      {target ? <Composer key={thread.key} threadKey={thread.key} item={target} onChange={onChange} /> : <div className="border-t px-4 py-3 text-center text-[13px] text-muted-foreground">Đã trả lời hết tin trong cuộc này.</div>}
    </div>
  );
}

/** Chữ đang gõ của từng cuộc: tin mới tới hay đổi cuộc không được làm mất. */
const drafts = new Map<string, string>();

/** Reply box for one conversation: AI draft, two-step send, skip. */
function Composer({ threadKey, item, onChange }: { threadKey: string; item: InboxItem; onChange: () => void }) {
  const [draft, setDraft] = useState(() => drafts.get(threadKey) ?? item.suggestion ?? "");
  const [offer, setOffer] = useState(""); // câu AI soạn khi ô đã có chữ
  const typed = useRef(drafts.get(threadKey) ?? "");
  const write = (text: string) => { drafts.set(threadKey, text); typed.current = text; setDraft(text); setArmed(false); };
  const [sources, setSources] = useState(item.suggestion ? item.sources : undefined); // undefined = chưa có câu AI soạn
  const [armed, setArmed] = useArmed(); // sending needs a second click
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // Khách nhắn thêm: trả lời sang tin mới, giữ chữ đang gõ, bắt xác nhận gửi lại.
  useEffect(() => {
    setArmed(false);
    setOffer("");
    setSources(item.suggestion ? item.sources : undefined);
    if (!drafts.get(threadKey)) setDraft(item.suggestion ?? "");
  }, [item.id, item.suggestion]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>, reload = true) => {
    setBusy(true);
    try { await fn(); if (reload) onChange(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  // The draft comes from the browser AI (opens a chat window), so it takes a while.
  const suggest = () => { setAsking(true); void run(async () => { const next = await api<InboxItem>("POST", `/api/inbox/${item.id}/suggest`); const text = next.suggestion || ""; if (typed.current.trim()) setOffer(text); else { setDraft(text); setSources(next.sources ?? []); } }, false).finally(() => setAsking(false)); };
  const send = () => {
    if (!draft.trim()) return toast("Nội dung trả lời đang trống");
    if (!armed) return setArmed(true);
    return run(async () => { await api("POST", `/api/inbox/${item.id}/reply`, { text: draft.trim() }); toast("Đã gửi trả lời"); drafts.delete(threadKey); typed.current = ""; setDraft(""); });
  };
  const ignore = () => run(() => api("PATCH", `/api/inbox/${item.id}`, { status: "ignored" }));

  return (
    <div className="grid gap-2 border-t bg-card px-4 py-3">
      <div className="truncate text-[12px] text-muted-foreground" title={item.text}>Đang trả lời {item.author || "Ẩn danh"}: “{item.text}”</div>
      {sources && <div className="break-words text-[12px] text-muted-foreground">{sources.length ? `AI soạn theo tài liệu: ${sources.join(", ")}` : "AI soạn: chưa có trong tài liệu, cần bạn xem"}</div>}
      <Textarea rows={2} className="min-h-0" aria-label="Nội dung trả lời" value={draft} onChange={(e) => write(e.target.value)} placeholder="Viết câu trả lời…" />
      {offer && <div className="rounded-lg bg-muted px-3 py-2 text-[13px]">AI gợi ý: {offer} <Button size="sm" variant="ghost" onClick={() => { write(offer); setOffer(""); }}>Dùng câu này</Button></div>}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={busy} onClick={suggest}>{asking ? "Đang hỏi AI…" : <><Icon name="sparkle" size={16} />AI gợi ý</>}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={ignore}>Bỏ qua</Button>
        <Button size="sm" variant="default" className="ml-auto" disabled={busy} onClick={send}>{armed ? "Bấm lần nữa để gửi" : "Gửi trả lời"}</Button>
      </div>
    </div>
  );
}
