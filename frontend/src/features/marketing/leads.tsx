import { navigateTo } from "@/dashboard/navigation";
import { useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { refreshBadges } from "@/dashboard/badge-events";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { act, Empty, LoadError, Seg, Stats, TopLine, fmt, shotUrl, usePolled } from "./shared";

interface Lead {
  id: string; author?: string; score?: number | string | null; reason?: string; radarName?: string; status: string; text: string; phone?: string; at?: string;
  commentUrl?: string; postUrl?: string; reply: string; sentAt?: string; error?: string; sending?: boolean; lastDry?: { at: string; shot?: string };
}
const STATUS: Record<string, string> = { new: "Mới", saved: "Tiềm năng", sent: "Đã trả lời", skipped: "Bỏ qua", contacted: "Đã liên hệ", ignored: "Bỏ qua" };
const FILTERS: [string, string][] = [["new", "Mới"], ["saved", "Tiềm năng"], ["sent", "Đã trả lời"], ["skipped", "Bỏ qua"], ["", "Tất cả"]];

export function LeadsTab() {
  const { data: all, error, reload } = usePolled<Lead[]>("/api/mk/leads");
  const [filter, setFilter] = useState("new");
  if (error && !all) return <LoadError message={error} retry={reload} />;
  if (!all) return null;

  // Màn “Tất cả khách” ghi "ignored" cho khách bỏ qua.
  const matches = (l: Lead, s: string) => l.status === s || (s === "skipped" && l.status === "ignored");
  const count = (s: string) => all.filter((l) => matches(l, s)).length;
  const list = all.filter((l) => !filter || matches(l, filter));
  const changed = async () => { await reload(); refreshBadges(); };
  return (
    <div className="grid gap-3.5">
      <TopLine desc="Người bình luận mà AI đánh giá là đang muốn mua. Sửa câu trả lời nếu cần rồi bấm Gửi — máy trả lời ngay dưới bình luận của họ."><Button variant="default" size="sm" onClick={() => navigateTo("mk-radar")}>Quản lý radar</Button></TopLine>
      <Stats items={[["Khách mới", count("new"), count("new") ? "warn" : ""], ["Đã lưu tiềm năng", count("saved"), "info"], ["Đã trả lời", count("sent"), "ok"]]} />
      <div><Seg value={filter} onChange={setFilter} options={FILTERS.map(([k, t]) => [k, <>{t} <span className="text-muted-foreground">{k ? count(k) : all.length}</span></>] as [string, React.ReactNode])} /></div>
      {list.length ? <div className="grid gap-3">{list.map((l) => <LeadCard key={l.id} lead={l} onChange={changed} />)}</div>
        : <Empty>{filter === "new" ? "Chưa có khách mới. Radar sẽ thêm khách ở đây sau mỗi lượt quét." : "Không có khách ở mục này."}</Empty>}
    </div>
  );
}

function LeadCard({ lead: l, onChange }: { lead: Lead; onChange: () => Promise<void> }) {
  const [reply, setReply] = useState(l.reply ?? "");
  const [rewriting, setRewriting] = useState(false);
  // Leads come from the AI radar (score/reason) or the group scanner (post + author only): hide the badge when there is no score.
  const hasScore = l.score !== "" && l.score != null && Number.isFinite(Number(l.score));
  const score = hasScore ? Number(l.score) : 0;
  const tone = score >= 80 ? "ok" : score >= 60 ? "info" : "warn";
  const meta = [fmt(l.at), l.radarName].filter(Boolean).join(" · ");

  const setStatus = async (status: string) => { if (await act(() => api("PATCH", `/api/mk/leads/${l.id}`, { status, reply }))) await onChange(); };
  const send = async () => {
    // Gửi kèm đúng câu đang hiện: không để khách nhận bản cũ khi bước lưu lỗi.
    await act(() => api("POST", `/api/mk/leads/${l.id}/send`, { dryRun: false, reply }), "Đã đưa vào hàng gửi");
    setTimeout(() => void onChange(), 800);
  };
  const rewrite = async () => {
    setRewriting(true);
    const r = await act(() => api<Lead>("POST", `/api/mk/leads/${l.id}/rewrite`));
    if (r) setReply(r.reply);
    setRewriting(false);
  };
  const copyPhone = async () => { try { await navigator.clipboard.writeText(l.phone!); toast("Đã chép số"); } catch { toast(l.phone!); } };

  return (
    <Card className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <b>{l.author || "Người dùng Facebook"}</b>
        {hasScore && <Badge variant={tone} title="Điểm khả năng mua">{score}</Badge>}
        <span className="text-muted-foreground">{meta}</span>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", l.status === "sent" ? "bg-primary-soft text-success" : "bg-muted text-muted-foreground")}>{STATUS[l.status] || "Mới"}</span>
      </div>
      <blockquote className="m-0 whitespace-pre-wrap break-words border-l-[3px] pl-3">{l.text}</blockquote>
      <div className="text-[13px]">
        {l.reason?.trim() && <><span className="text-muted-foreground">AI:</span> {l.reason.trim()} · </>}
        {l.phone && <><Button size="sm" variant="ghost" onClick={copyPhone}><Icon name="phone" size={13} />{l.phone}</Button> · </>}
        <a className="text-primary" href={l.commentUrl || l.postUrl} target="_blank" rel="noopener noreferrer">{l.commentUrl ? "mở bình luận" : "mở bài viết"}</a>
      </div>
      {l.status !== "sent" ? <Textarea rows={2} aria-label={`Câu trả lời cho ${l.author || "khách"}`} className="min-h-0" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Câu trả lời…" /> : <div className="text-muted-foreground">Đã trả lời lúc {fmt(l.sentAt)}: {l.reply}</div>}
      {l.error && <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">{l.error}</div>}
      {l.lastDry?.shot && <div className="text-muted-foreground">Chạy thử {fmt(l.lastDry.at)}: <a className="text-primary" href={shotUrl(l.lastDry.shot)} target="_blank" rel="noreferrer">xem ảnh chụp</a></div>}
      {l.status !== "sent" && (
        <footer className="flex flex-wrap gap-1.5">
          {l.sending ? <span className="text-muted-foreground">đang gửi…</span> : <Button size="sm" variant="default" disabled={!l.commentUrl} title={l.commentUrl ? undefined : "Bình luận không có link riêng"} onClick={send}>Gửi</Button>}
          <Button size="sm" variant="ghost" disabled={rewriting} onClick={rewrite}>{rewriting ? "Đang viết…" : "Viết lại"}</Button>
          {l.status !== "saved" && <Button size="sm" variant="ghost" onClick={() => setStatus("saved")}>Lưu tiềm năng</Button>}
          {STATUS[l.status] !== STATUS.skipped ? <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setStatus("skipped")}>Bỏ qua</Button> : <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setStatus("new")}>Đưa về Mới</Button>}
        </footer>
      )}
    </Card>
  );
}
