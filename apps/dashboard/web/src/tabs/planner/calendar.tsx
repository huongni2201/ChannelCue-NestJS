import { useEffect, useRef, useState } from "react";
import { useApp } from "@/app-context";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { openComposer } from "@/lib/composer";
import { cn } from "@/lib/utils";
import { PostChip } from "./post-chip";
import { addDays, sameDay, startOfDay, startOfWeek, type Post } from "./post-model";

const DAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const HOUR_PX = 48;

export function CalendarTab() {
  const { state } = useApp();
  const posts = (state?.posts ?? []) as Post[];
  const [view, setView] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const scroller = useRef<HTMLDivElement>(null);
  const isWeek = view === "week";
  // Start the week view near the working day instead of midnight.
  useEffect(() => { if (isWeek && scroller.current) scroller.current.scrollTop = 7 * HOUR_PX; }, [isWeek]);

  const start = isWeek ? startOfWeek(anchor) : startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const end = addDays(start, isWeek ? 7 : 42);
  const inRange = posts.filter((p) => p.scheduledAt && new Date(p.scheduledAt) >= start && new Date(p.scheduledAt) < end);
  const drafts = posts.filter((p) => !p.scheduledAt);
  const today = startOfDay(new Date());
  const last = addDays(end, -1);
  const title = isWeek ? `${start.getDate()}/${start.getMonth() + 1} – ${last.getDate()}/${last.getMonth() + 1}/${last.getFullYear()}` : `Tháng ${anchor.getMonth() + 1}, ${anchor.getFullYear()}`;

  const move = (k: number) => {
    if (!k) return setAnchor(startOfDay(new Date()));
    setAnchor(isWeek ? addDays(anchor, 7 * k) : new Date(anchor.getFullYear(), anchor.getMonth() + k, 1));
  };
  const pickSlot = (at: Date) => (at < new Date() ? toast("Khung giờ này đã qua") : openComposer({ scheduledAt: at }));
  const edit = (postId: string) => openComposer({ postId });
  const at = (d: Date, hour: number) => { const x = new Date(d); x.setHours(hour, 0, 0, 0); return x; };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-0.5 rounded-[10px] bg-muted p-[3px]">
          {([["week", "Tuần"], ["month", "Tháng"]] as const).map(([k, label]) => <button key={k} onClick={() => setView(k)} className={cn("rounded-lg px-3 py-1 text-[13px]", k === view && "bg-card shadow-sm")}>{label}</button>)}
        </div>
        <Button size="sm" variant="ghost" aria-label="Trước" onClick={() => move(-1)}>‹</Button>
        <Button size="sm" variant="ghost" onClick={() => move(0)}>Hôm nay</Button>
        <Button size="sm" variant="ghost" aria-label="Sau" onClick={() => move(1)}>›</Button>
        <h2 className="m-0 text-base font-semibold">{title}</h2>
        <span className="ml-auto text-muted-foreground">{inRange.length} bài trong {isWeek ? "tuần" : "tháng"}</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_220px]">
        <div ref={scroller} className="max-h-[calc(100vh-260px)] min-h-[360px] overflow-auto rounded-xl border bg-card">
          {isWeek ? (
            <div className="grid min-w-[760px] grid-cols-[56px_repeat(7,1fr)]">
              <div className="sticky top-0 z-10 border-b bg-card" />
              {DAYS.map((d, i) => { const day = addDays(start, i); return <div key={d} className={cn("sticky top-0 z-10 border-b border-l bg-card py-1.5 text-center text-xs text-muted-foreground", sameDay(day, today) && "text-primary")}>{d}<b className="block text-base text-foreground">{day.getDate()}</b></div>; })}
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="contents">
                  <div className="border-b pr-1 pt-0.5 text-right text-[11px] text-muted-foreground" style={{ height: HOUR_PX }}>{String(h).padStart(2, "0")}:00</div>
                  {Array.from({ length: 7 }, (_, i) => {
                    const day = addDays(start, i);
                    const here = inRange.filter((p) => { const t = new Date(p.scheduledAt!); return sameDay(t, day) && t.getHours() === h; });
                    const past = new Date(day).setHours(h + 1) < Date.now();
                    return <div key={i} onClick={() => pickSlot(at(day, h))} className={cn("grid cursor-pointer content-start gap-0.5 overflow-hidden border-b border-l p-0.5 hover:bg-muted/50", past && "bg-muted/40")} style={{ height: HOUR_PX }}>{here.map((p) => <PostChip key={p.id} post={p} onOpen={edit} />)}</div>;
                  })}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-7">
              {DAYS.map((d) => <div key={d} className="border-b py-1.5 text-center text-xs text-muted-foreground">{d}</div>)}
              {Array.from({ length: 42 }, (_, i) => {
                const day = addDays(start, i);
                const here = inRange.filter((p) => sameDay(new Date(p.scheduledAt!), day));
                return (
                  <div key={i} onClick={() => pickSlot(at(day, 9))} className={cn("grid min-h-24 cursor-pointer content-start gap-0.5 border-b border-l p-1 hover:bg-muted/50", day.getMonth() !== anchor.getMonth() && "bg-muted/40 text-muted-foreground", sameDay(day, today) && "bg-primary-soft")}>
                    <div className="text-xs font-semibold">{day.getDate()}</div>
                    {here.slice(0, 3).map((p) => <PostChip key={p.id} post={p} onOpen={edit} />)}
                    {here.length > 3 && <button className="text-left text-xs text-primary" onClick={(e) => { e.stopPropagation(); setView("week"); setAnchor(day); }}>+{here.length - 3} bài nữa</button>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <aside className="grid content-start gap-1.5">
          <h3 className="m-0 text-[13.5px] font-semibold">Bản nháp <span className="font-normal text-muted-foreground">{drafts.length}</span></h3>
          {drafts.length ? drafts.map((p) => <PostChip key={p.id} post={p} onOpen={edit} />) : <p className="m-0 text-muted-foreground">Bài lưu nháp sẽ nằm ở đây cho tới khi bạn hẹn giờ.</p>}
          <Button size="sm" onClick={() => openComposer({})}>＋ Viết nháp</Button>
        </aside>
      </div>
    </div>
  );
}
