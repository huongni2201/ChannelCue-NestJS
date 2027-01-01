import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { useApp } from "@/dashboard/app-context";
import { useFields } from "@/dashboard/field-context";
import { FieldFilter, FieldTag, matchesField } from "@/dashboard/field-tag";
import { UnassignedPages } from "@/dashboard/unassigned-pages";
import { useRemote } from "@/shared/lib/use-remote";
import { api, get } from "@/dashboard/api";
import { Button } from "@/shared/ui/button";
import { Segmented } from "@/shared/ui/choice";
import { Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { openComposer } from "@/features/planner/open-composer";
import { cn } from "@/shared/lib/utils";
import { useDestinations } from "./composer/use-destinations";
import { PostChip } from "./post-chip";
import { SheetPanel } from "./sheet-panel";
import { addDays, sameDay, startOfDay, startOfWeek, type Post } from "./post-model";
import { ConfirmButton } from "@/shared/ui/action-button";

const DAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const HOUR_PX = 48;
/** Ô lịch bấm được cả bằng bàn phím (bên trong có nút bài nên không dùng <button>). */
const slotButton = (pick: () => void, label: string) => ({
  role: "button", tabIndex: 0, "aria-label": label, onClick: pick,
  onKeyDown: (e: { key: string; target: EventTarget; currentTarget: EventTarget; preventDefault: () => void }) => {
    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(); }
  },
});
const CATEGORIES = ["Mẹo hay", "Review", "Hài hước", "Bán hàng"] as const;

type EvergreenPost = Post & { category?: string; evergreen?: boolean; recycledFrom?: string };
interface EvergreenSlot {
  id: string;
  target: { accountId: string; type: string; targetId: string; targetName: string };
  hours: number[];
  category: string | null;
  active: boolean;
  fieldId?: string;
}

function EvergreenPanel({ onClose }: { onClose: () => void }) {
  const { state } = useApp();
  const fbAccounts = (state?.accounts ?? []).filter((a) => a.platform === "facebook");

  const [accountId, setAccountId] = useState(fbAccounts[0]?.id || "");
  const [targetVal, setTargetVal] = useState("profile:");
  const [hoursText, setHoursText] = useState("11, 19, 21");
  const hoursTyped = useRef(false); // đã tự gõ giờ thì gợi ý không đè
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: dests } = useDestinations(accountId);
  // Khung đăng lại vào Page chọn bài theo lĩnh vực của Page, nên hiện mọi Page đã gán, không chỉ lĩnh vực đang chọn.
  const { fields, pages: known } = useFields();
  const owned = new Set(known.filter((p) => p.fieldId).map((p) => p.id));
  const allPages = dests?.pages ?? [];
  const assignedPages = fields.length > 1 ? allPages.filter((p) => owned.has(p.id)) : allPages;

  const readSlots = useCallback((signal: AbortSignal) => get<EvergreenSlot[]>("/api/evergreen/slots", signal), []);
  const { data: slots = [], error: slotsError, reload: loadSlots, replace } = useRemote(readSlots);
  useEffect(() => { if (slotsError) toast(slotsError); }, [slotsError]);

  useEffect(() => {
    if (!accountId && fbAccounts[0]?.id) setAccountId(fbAccounts[0].id);
  }, [fbAccounts, accountId]);

  const targetOptions = (() => {
    const acc = fbAccounts.find((a) => a.id === accountId);
    if (!acc) return [] as { value: string; type: string; targetId: string; targetName: string; label: string }[];
    const list = [
      {
        value: "profile:",
        type: "profile",
        targetId: "",
        targetName: dests?.profile?.name || acc.profileName || acc.label,
        label: `Trang cá nhân · ${dests?.profile?.name || acc.profileName || acc.label}`,
      },
    ];
    for (const p of assignedPages) {
      list.push({ value: `page:${p.id}`, type: "page", targetId: p.id, targetName: p.name, label: `Trang · ${p.name}` });
    }
    for (const g of dests?.groups ?? []) {
      list.push({ value: `group:${g.id}`, type: "group", targetId: g.id, targetName: g.name, label: `Nhóm · ${g.name}` });
    }
    return list;
  })();

  const selectedTarget = targetOptions.find((o) => o.value === targetVal) ?? targetOptions[0];
  const bestKey = selectedTarget?.type === "page" ? selectedTarget.targetId : accountId;

  useEffect(() => {
    if (!bestKey) return;
    let alive = true;
    api<{ hours: number[] }>("GET", `/api/analytics/best-time?platform=facebook&account=${encodeURIComponent(bestKey)}`)
      .then((res) => { if (alive && !hoursTyped.current && Array.isArray(res?.hours) && res.hours.length) setHoursText(res.hours.join(", ")); })
      .catch(() => {});
    return () => { alive = false; };
  }, [bestKey]);

  const addSlot = async () => {
    if (!accountId || !selectedTarget) return toast("Chọn nơi đăng trước");
    const hours = hoursText
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23);
    if (!hours.length) return toast("Nhập ít nhất một khung giờ từ 0 đến 23");
    setSaving(true);
    try {
      await api("POST", "/api/evergreen/slots", {
        target: { accountId, type: selectedTarget.type, targetId: selectedTarget.targetId, targetName: selectedTarget.targetName },
        hours,
        category: category || null,
        active: true,
      });
      toast("Đã thêm khung giờ Evergreen");
      loadSlots();
    } catch (e) {
      toast((e as Error).message);
    }
    setSaving(false);
  };

  const removeSlot = async (id: string) => {
    try {
      await api("DELETE", `/api/evergreen/slots/${id}`);
      replace(slots.filter(s => s.id !== id));
      toast("Đã xoá khung giờ");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="mb-3 grid gap-3 rounded-xl border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Kho Evergreen · Khung giờ tự đăng lại</h3>
          <p className="m-0 text-xs text-muted-foreground">Khi trống lịch trong ±3 giờ, hệ thống chọn bài đã đăng ≥ 30 ngày trong kho Evergreen và viết lại bằng AI.</p>
          {fields.length > 1 && <p className="m-0 text-xs text-muted-foreground">Nhóm và trang cá nhân chỉ đăng lại bài của lĩnh vực đang chọn lúc thêm khung.</p>}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>Đóng</Button>
      </div>
      <div className="grid gap-2 md:grid-cols-[1fr_1fr_160px_140px_auto]">
        <Select aria-label="Tài khoản Evergreen" value={accountId} onChange={(e) => { setAccountId(e.target.value); setTargetVal("profile:"); }}>
          {fbAccounts.map((a) => <option key={a.id} value={a.id}>{a.profileName || a.label}</option>)}
        </Select>
        <Select aria-label="Nơi đăng Evergreen" value={selectedTarget?.value || "profile:"} onChange={(e) => setTargetVal(e.target.value)}>
          {targetOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <Input aria-label="Khung giờ (0-23)" value={hoursText} onChange={(e) => { hoursTyped.current = true; setHoursText(e.target.value); }} placeholder="11, 19, 21" />
        <Select aria-label="Chủ đề Evergreen" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Tất cả chủ đề</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Button size="sm" variant="default" disabled={saving || !fbAccounts.length} onClick={addSlot}>Thêm khung giờ</Button>
      </div>
      <UnassignedPages count={allPages.length - assignedPages.length} />
      {slots.length > 0 ? (
        <div className="grid gap-1.5">
          {slots.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px]">
              <span className="font-semibold">{s.target.targetName || s.target.targetId || s.target.accountId}</span>
              {s.target.type !== "page" && <FieldTag fieldId={s.fieldId} />}
              <span className="text-muted-foreground">{s.hours.map((h) => `${h}h`).join(" · ")}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{s.category || "Tất cả chủ đề"}</span>
              <ConfirmButton size="sm" variant="ghost" className="ml-auto text-destructive" onConfirm={() => removeSlot(s.id)} />
            </div>
          ))}
        </div>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">Chưa có khung giờ Evergreen nào.</p>
      )}
    </div>
  );
}

export function CalendarTab() {
  const { state } = useApp();
  const [field, setField] = useState("all");
  const posts = ((state?.posts ?? []) as EvergreenPost[]).filter((p) => matchesField(field, p));
  const [view, setView] = useState<"list" | "week" | "month">(() => window.innerWidth < 1024 ? "list" : "week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [showEvergreen, setShowEvergreen] = useState(false);
  const [showSheet, setShowSheet] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const isWeek = view !== "month";
  // Start the week view near the working day instead of midnight.
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = view === "week" ? 7 * HOUR_PX : 0; }, [view, anchor]);

  const start = isWeek ? startOfWeek(anchor) : startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const end = addDays(start, isWeek ? 7 : 42);
  const inRange = posts.filter((p) => p.scheduledAt && new Date(p.scheduledAt) >= start && new Date(p.scheduledAt) < end);
  const byHour = new Map<string, typeof inRange>(); // lịch tuần có 168 ô: không lọc lại toàn bộ bài cho từng ô
  for (const p of inRange) {
    const t = new Date(p.scheduledAt!), key = `${t.toDateString()} ${t.getHours()}`;
    const list = byHour.get(key);
    if (list) list.push(p); else byHour.set(key, [p]);
  }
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
  // `compact`: ô lịch tuần, tháng.
  const renderChip = (compact: boolean) => (p: EvergreenPost) => (
    <div key={p.id} className="flex min-w-0 items-center gap-1">
      {p.recycledFrom && (
        <span className="inline-flex flex-none items-center gap-0.5 rounded bg-primary-soft px-1 py-0.5 text-[10px] font-medium text-primary" title="Bài đăng lại từ kho Evergreen">
          <Icon name="refresh" size={10} />Đăng lại
        </span>
      )}
      <div className="min-w-0 flex-1"><PostChip post={p} onOpen={edit} compact={compact} /></div>
    </div>
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented label="Kiểu xem lịch" value={view} onChange={setView} options={[["list", "Danh sách"], ["week", "Tuần"], ["month", "Tháng"]]} />
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Trước" onClick={() => move(-1)}>‹</Button>
          <Button size="sm" variant="ghost" onClick={() => move(0)}>Hôm nay</Button>
          <Button size="sm" variant="ghost" aria-label="Sau" onClick={() => move(1)}>›</Button>
        </div>
        <h2 className="m-0 text-base font-semibold">{title}</h2>
        <FieldFilter value={field} onChange={setField} />
        <Button size="sm" variant={showEvergreen ? "default" : "ghost"} className="ml-auto" onClick={() => setShowEvergreen((v) => !v)}>Kho Evergreen</Button>
        <Button size="sm" variant={showSheet ? "default" : "ghost"} onClick={() => setShowSheet((v) => !v)}>Google Sheet</Button>
        <span className="text-muted-foreground">{inRange.length} bài trong {isWeek ? "tuần" : "tháng"}</span>
      </div>
      {showEvergreen && <EvergreenPanel onClose={() => setShowEvergreen(false)} />}
      {showSheet && <SheetPanel onClose={() => setShowSheet(false)} />}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div ref={scroller} className={cn("overflow-auto rounded-xl border bg-card", view !== "list" && "max-h-[calc(100vh-260px)] min-h-[360px]")}>
          {view === "list" ? (
            <div className="divide-y">
              {Array.from({ length: 7 }, (_, i) => {
                const day = addDays(start, i);
                const here = inRange.filter(p => sameDay(new Date(p.scheduledAt!), day))
                  .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));
                const slot = new Date(Math.max(at(day, 9).getTime(), Math.ceil((Date.now() + 60_000) / 900_000) * 900_000));
                return (
                  <section key={i} className={cn("grid grid-cols-1 gap-2 p-3", sameDay(day, today) && "bg-primary-soft")}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold">{sameDay(day, today) ? "Hôm nay" : DAYS[i]} · {day.getDate()}/{day.getMonth() + 1}</h3>
                      {sameDay(slot, day) && <Button size="sm" variant="ghost" onClick={() => pickSlot(slot)}>+ Hẹn giờ</Button>}
                    </div>
                    {here.length ? here.map(renderChip(false)) : <span className="text-xs text-muted-foreground">Chưa có bài</span>}
                  </section>
                );
              })}
            </div>
          ) : isWeek ? (
            <div className="grid min-w-[700px] grid-cols-[56px_repeat(7,1fr)]">
              <div className="sticky top-0 z-10 border-b bg-card" />
              {DAYS.map((d, i) => { const day = addDays(start, i); return <div key={d} className={cn("sticky top-0 z-10 border-b border-l bg-card py-1.5 text-center text-xs text-muted-foreground", sameDay(day, today) && "text-primary")}>{d}<b className="block text-base text-foreground">{day.getDate()}</b></div>; })}
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="contents">
                  <div className="border-b pr-1 pt-0.5 text-right text-[11px] text-muted-foreground" style={{ height: HOUR_PX }}>{String(h).padStart(2, "0")}:00</div>
                  {Array.from({ length: 7 }, (_, i) => {
                    const day = addDays(start, i);
                    const here = byHour.get(`${day.toDateString()} ${h}`) ?? [];
                    const past = new Date(day).setHours(h + 1) < Date.now();
                    return <div key={i} {...slotButton(() => pickSlot(at(day, h)), `Đặt bài ${day.getDate()}/${day.getMonth() + 1} lúc ${h} giờ`)} className={cn("grid cursor-pointer content-start gap-0.5 overflow-auto border-b border-l p-0.5 hover:bg-muted/50", past && "bg-muted/40")} style={{ height: HOUR_PX }}>
                      {here.length > 1 && <span className="pointer-events-none justify-self-end text-[10px] font-semibold text-primary">{here.length} bài</span>}
                      {here.map(renderChip(true))}
                    </div>;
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
                  <div key={i} {...slotButton(() => pickSlot(at(day, 9)), `Đặt bài ngày ${day.getDate()}/${day.getMonth() + 1}`)} className={cn("grid min-h-24 cursor-pointer content-start gap-0.5 border-b border-l p-1 hover:bg-muted/50", day.getMonth() !== anchor.getMonth() && "bg-muted/40 text-muted-foreground", sameDay(day, today) && "bg-primary-soft")}>
                    <div className="text-xs font-semibold">{day.getDate()}</div>
                    {here.slice(0, 3).map(renderChip(true))}
                    {here.length > 3 && <button className="text-left text-xs text-primary" onClick={(e) => { e.stopPropagation(); setView("week"); setAnchor(day); }}>+{here.length - 3} bài nữa</button>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <aside className="grid content-start gap-1.5">
          <h3 className="m-0 text-sm font-semibold">Bản nháp <span className="font-normal text-muted-foreground">{drafts.length}</span></h3>
          {drafts.length ? drafts.map(renderChip(false)) : <p className="m-0 text-muted-foreground">Bài lưu nháp sẽ nằm ở đây cho tới khi bạn hẹn giờ.</p>}
          <Button size="sm" onClick={() => openComposer({})}>＋ Viết nháp</Button>
        </aside>
      </div>
    </div>
  );
}
