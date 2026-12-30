import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Dialog } from "@/shared/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { act, ConfirmDelete, Empty, LoadError, Stats, StatusPill, TopLine, accountSelect, fmt, lines, shotUrl, useAccountName, useFbAccounts, usePolled } from "./shared";

interface Bump {
  id: string; label: string; accountId: string; postUrl: string; times: string[]; comments: string[]; deleteOld: boolean; active: boolean; dryRun?: boolean;
  history?: { status: string; at: string; slot?: string; deleted?: boolean; foundOld?: boolean; error?: string; note?: string; text?: string; shot?: string }[];
}
interface BumpData { items: Bump[]; today: number; cap: number }
const RESULT: Record<string, string> = { ok: "Đã úp", dry: "Chạy thử", failed: "Lỗi", skip: "Bỏ qua" };
const RESULT_COLOR: Record<string, string> = { ok: "text-success", failed: "text-destructive" };
const DEFAULTS = { label: "", postUrl: "", times: ["08:30", "12:15", "20:30"], comments: ["Up", "{Còn hàng|Vẫn còn} nhé mọi người", "Ai cần {inbox|nhắn} mình nha"], deleteOld: true, active: true };

export function BumpTab() {
  const { data: d, error, reload } = usePolled<BumpData>("/api/mk/bumps");
  const [editing, setEditing] = useState<Bump | "new" | null>(null);
  const accountName = useAccountName();
  const fbs = useFbAccounts();
  if (error && !d) return <LoadError message={error} retry={reload} />;
  if (!d) return null;

  const active = d.items.filter((b) => b.active);
  const allTimes = active.flatMap((b) => b.times).sort();
  const next = allTimes.find((t) => t > new Date().toTimeString().slice(0, 5)) || allTimes[0];
  const open = (b: Bump | "new") => (fbs.length ? setEditing(b) : toast("Cần thêm một tài khoản Facebook trước"));
  return (
    <div className="grid gap-3.5">
      <TopLine desc="Tự bình luận vào bài của bạn theo giờ cố định để bài nổi lên đầu nhóm. Xoá bình luận úp lần trước để bài không bị rác."><Button variant="default" size="sm" onClick={() => open("new")}>＋ Thêm lịch úp</Button></TopLine>
      <Stats items={[["Lịch đang bật", active.length, active.length ? "info" : ""], ["Lượt úp hôm nay", `${d.today} / ${d.cap}`, d.today >= d.cap ? "warn" : ""], ["Lượt kế tiếp", next || "—"]]} />
      {d.items.length ? d.items.map((b) => (
        <Card key={b.id} className="grid gap-2.5">
          <header className="flex items-center gap-3">
            <div><h3 className="m-0 text-sm font-semibold">{b.label}</h3><div className="text-muted-foreground">{accountName(b.accountId)} · {b.comments.length} mẫu bình luận{b.deleteOld ? " · xoá bình luận cũ" : ""}{b.dryRun && <> · <b>chạy thử</b></>}</div></div>
            <StatusPill on={b.active} onLabel="Đang bật" offLabel="Đang tắt" />
          </header>
          <div className="flex flex-wrap gap-1">{b.times.map((t) => <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-xs">{t}</span>)}</div>
          <a className="truncate text-[13px] text-muted-foreground" href={b.postUrl} target="_blank" rel="noopener noreferrer">{b.postUrl}</a>
          {!!b.history?.length && (
            <div className="grid gap-1 text-xs">
              {b.history.slice(0, 5).map((h, i) => (
                <div key={i} className="rounded-lg bg-muted px-2 py-1">
                  <span className={cn("font-semibold", RESULT_COLOR[h.status])}>{RESULT[h.status] || h.status}</span>{" "}
                  <span className="text-muted-foreground">{fmt(h.at)}{h.slot ? ` · ${h.slot}` : ""}{h.deleted ? " · đã xoá bình luận cũ" : h.foundOld && h.status === "dry" ? " · thấy bình luận cũ" : ""}</span>
                  <div>{h.error || h.note || h.text}{h.shot && <> <a className="text-primary" href={shotUrl(h.shot)} target="_blank" rel="noreferrer">ảnh chụp</a></>}</div>
                </div>
              ))}
            </div>
          )}
          <footer className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={async () => { await act(() => api("POST", "/api/mk/bumps", { ...b, active: !b.active })); await reload(); }}>{b.active ? "Tắt" : "Bật"}</Button>
            <Button size="sm" onClick={async () => { await act(() => api("POST", `/api/mk/bumps/${b.id}/run`), "Đang úp bài"); await reload(); }}>Úp ngay</Button>
            <Button size="sm" variant="ghost" onClick={() => open(b)}>Sửa</Button>
            <ConfirmDelete onConfirm={async () => { await act(() => api("DELETE", `/api/mk/bumps/${b.id}`), "Đã xoá"); await reload(); }} />
          </footer>
        </Card>
      )) : <Empty>Chưa có lịch úp bài nào.</Empty>}
      {editing && <Dialog open onClose={() => setEditing(null)} label="Lịch úp bài"><BumpForm bump={editing === "new" ? undefined : editing} fbs={fbs} cap={d.cap} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} /></Dialog>}
    </div>
  );
}

function BumpForm({ bump: b, fbs, cap, onClose, onSaved }: { bump?: Bump; fbs: { id: string; label: string }[]; cap: number; onClose: () => void; onSaved: () => void }) {
  const v = b ?? { ...DEFAULTS, accountId: fbs[0].id };
  const [label, setLabel] = useState(v.label);
  const [accountId, setAccountId] = useState(v.accountId);
  const [postUrl, setPostUrl] = useState(v.postUrl);
  const [times, setTimes] = useState(v.times.join("\n"));
  const [comments, setComments] = useState(v.comments.join("\n"));
  const [deleteOld, setDeleteOld] = useState(v.deleteOld);
  const [dailyCap, setDailyCap] = useState(cap);
  const [active, setActive] = useState(v.active);

  const save = async () => {
    if (!postUrl.trim()) return toast("Dán link bài cần úp trước");
    if (!lines(times).length) return toast("Thêm ít nhất một giờ úp, ví dụ 08:30");
    const ok = await act(() => api("POST", "/api/mk/bumps", { id: b?.id, label, accountId, postUrl, times: lines(times), comments: lines(comments), deleteOld, dryRun: !!b?.dryRun, active, bumpDailyCap: dailyCap }), "Đã lưu");
    if (ok) onSaved();
  };
  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">{b ? "Sửa lịch úp" : "Lịch úp bài"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tên gợi nhớ"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: Bài bán máy lọc nước" /></Field>
        <Field label="Tài khoản"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accountSelect(fbs, accountId)}</Select></Field>
      </div>
      <Field label="Link bài của bạn"><Input value={postUrl} onChange={(e) => setPostUrl(e.target.value)} placeholder="https://www.facebook.com/groups/…/posts/…" /></Field>
      <Field label="Giờ úp (mỗi dòng một giờ, dạng 08:30)"><Textarea rows={3} className="min-h-0" value={times} onChange={(e) => setTimes(e.target.value)} /></Field>
      <Field label="Mẫu bình luận úp (mỗi dòng một mẫu, xoay vòng, dùng {a|b} để đổi chữ)"><Textarea rows={4} className="min-h-0" value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
      <Checkbox className="mt-3" checked={deleteOld} onChange={(e) => setDeleteOld(e.target.checked)}>Xoá bình luận úp lần trước rồi mới úp mới</Checkbox>
      <Field label="Giới hạn chung mọi lịch: tối đa lượt úp mỗi ngày"><Input type="number" min={1} max={200} value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} /></Field>
      <Checkbox className="mt-3" checked={active} onChange={(e) => setActive(e.target.checked)}>Bật tự úp theo giờ</Checkbox>
      <div className="mt-4 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={onClose}>Huỷ</Button><Button size="sm" variant="default" onClick={save}>Lưu</Button></div>
    </div>
  );
}
