import { useCallback, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { cn } from "@/shared/lib/utils";
import { useCare } from "@/dashboard/use-care";
import { CampaignEditor } from "./editor";
import type { Campaign } from "./types";
import { useArmed } from "@/shared/ui/action-button";

// Giao diện công khai cho feature khác (Planner dùng khi nhúng form tạo chiến dịch).
export { CampaignEditor } from "./editor";
export type { Campaign } from "./types";

const HOW_LABEL: Record<string, string> = { live: " · bình luận thật", queue: " · AI soạn, chờ bạn duyệt", dry: " · chạy thử (chỉ gõ, không gửi)" };
const HISTORY_LABEL: Record<string, string> = { ok: "Đã bình luận", dry: "Chạy thử", queued: "Chờ duyệt", failed: "Lỗi", scan: "Đã quét", skip: "Bỏ qua", skipped: "Bỏ qua" };
const HISTORY_COLOR: Record<string, string> = { ok: "text-success", failed: "text-destructive", queued: "text-warning" };
const REFRESH_MS = 10_000;

interface Guard { caps: { hourly: number; daily: number }; accounts: { id: string; label?: string; last24h: number; blockedUntil?: string }[] }

export function CampaignsTab() {
  const { state } = useApp();
  const { mode } = useCare();
  const [editing, setEditing] = useState<Campaign | "new" | null>(null);
  const readList = useCallback((signal: AbortSignal) => get<Campaign[]>("/api/campaigns", signal), []);
  const readGuard = useCallback((signal: AbortSignal) => get<Guard>("/api/guard", signal), []);
  const { data: list, error, reload: reloadList } = useRemote(readList, editing ? undefined : REFRESH_MS);
  const { data: guard, reload: reloadGuard } = useRemote(readGuard, editing ? undefined : REFRESH_MS);
  const load = () => Promise.all([reloadList(), reloadGuard()]);


  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try { await fn(); if (done) toast(done); await load(); } catch (e) { toast((e as Error).message); }
  };

  const openEditor = (target: Campaign | "new") => {
    if (!state?.accounts.some((a) => a.platform === "facebook")) return toast("Cần thêm một kênh Facebook trước");
    setEditing(target);
  };

  if (error && !list) return <Alert variant="error">{error} <Button onClick={load}>Thử lại</Button></Alert>;
  return (
    <div>
      {error && <Alert variant="error">{error} <Button onClick={load}>Thử lại</Button></Alert>}
      <div className="mb-3 flex items-start gap-3">
        <p className="text-muted-foreground">Tự đọc bài mới trong nhóm, bài nào có từ khoá thì vào bình luận. Mỗi bài chỉ bình luận một lần, có giới hạn mỗi ngày.</p>
        <Button variant="default" size="sm" className="ml-auto shrink-0" onClick={() => openEditor("new")}>＋ Chiến dịch mới</Button>
      </div>
      {list?.length === 0 && <div className="py-8 text-center text-muted-foreground">Chưa có chiến dịch nào.</div>}
      <div className="grid gap-3.5">
        {list?.map((c) => (
          <CampaignCard key={c.id} c={c} needsApproval={mode === "automatic" && !c.autoApprove}
            onToggle={() => act(() => api("PATCH", `/api/campaigns/${c.id}`, { active: !c.active }))}
            onRun={() => act(() => api("POST", `/api/campaigns/${c.id}/run`), "Đã đưa vào hàng chờ, chạy ngầm vài phút")}
            onEdit={() => openEditor(c)}
            onDelete={() => act(() => api("DELETE", `/api/campaigns/${c.id}`))} />
        ))}
      </div>
      {guard && (
        <div className="mt-3 text-muted-foreground">
          Giới hạn chung mỗi tài khoản: {guard.caps.hourly} lượt/giờ, {guard.caps.daily} lượt/24 giờ (đổi trong Cài đặt).
          {guard.accounts.filter((a) => a.last24h || a.blockedUntil).map((a) => {
            const resting = a.blockedUntil && Date.parse(a.blockedUntil) > Date.now();
            return (
              <div key={a.id}>{a.label || a.id}: {a.last24h}/{guard.caps.daily} lượt 24 giờ qua
                {resting && <> · <b>đang nghỉ tới {new Date(a.blockedUntil!).toLocaleString("vi-VN")}</b> <Button size="sm" variant="ghost" onClick={() => act(() => api("POST", `/api/guard/${a.id}/unblock`), "Đã cho tài khoản chạy lại")}>Cho chạy lại</Button></>}
              </div>
            );
          })}
        </div>
      )}
      {editing && <CampaignEditor campaign={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
}

function CampaignCard({ c, needsApproval, onToggle, onRun, onEdit, onDelete }: { c: Campaign; needsApproval: boolean; onToggle: () => void; onRun: () => void; onEdit: () => void; onDelete: () => void }) {
  const { state } = useApp();
  const [armed, setArmed] = useArmed(); // delete needs a second click
  const account = state?.accounts.find((a) => a.id === c.accountId);
  const today = new Date().toDateString();
  const okToday = (c.history ?? []).filter((h) => h.status === "ok" && new Date(h.at).toDateString() === today).length;
  const status = c.running ? ["Đang chạy", "bg-warning-soft text-warning"] : c.active ? ["Đang bật", "bg-primary-soft text-success"] : ["Đang tắt", "bg-muted text-muted-foreground"];
  return (
    <Card className="grid gap-2.5">
      <header className="flex items-center gap-3">
        {account && <AccountAvatar account={account} />}
        <div>
          <h3 className="m-0 text-[13px] font-semibold">{c.name}</h3>
          <div className="text-muted-foreground">{c.groups.length} nhóm · mỗi {c.intervalMin} phút · hôm nay {okToday}/{c.dailyLimit}{c.reaction ? " · kèm thả cảm xúc" : ""}{HOW_LABEL[c.how ?? ""] || ""}{c.aiMode ? " · AI viết bình luận" : ""}</div>
        </div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", status[1])}>{status[0]}</span>
      </header>
      {needsApproval && <p className="m-0 text-xs text-warning">Mới đổi: bình luận của chiến dịch này chờ bạn duyệt. Muốn tự đăng, bấm Sửa và bật "Đăng không cần duyệt".</p>}
      <div className="flex flex-wrap gap-1">
        {c.keywords.length ? c.keywords.map((k) => <span key={k} className="rounded-full bg-muted px-2 py-0.5 text-xs">{k}</span>) : <span className="text-muted-foreground">Mọi bài (không lọc từ khoá)</span>}
      </div>
      <div className="grid gap-1 text-xs">
        {(c.history ?? []).slice(0, 6).map((h, i) => (
          <div key={i} className="grid grid-cols-[90px_1fr] gap-x-2 rounded-lg bg-muted px-2 py-1">
            <span className={cn("font-semibold", HISTORY_COLOR[h.status])}>{HISTORY_LABEL[h.status] || h.status}</span>
            <span className="text-muted-foreground">{new Date(h.at).toLocaleString("vi-VN")} · {h.group || ""}</span>
            <span className="col-start-2 break-words">{h.error || h.note || h.text || ""}{h.url && <> <a href={h.url} target="_blank" rel="noreferrer" className="text-primary">mở bài</a></>}</span>
          </div>
        ))}
        {!c.history?.length && <div className="text-muted-foreground">Chưa chạy lần nào.</div>}
      </div>
      <footer className="flex gap-1.5">
        <Button size="sm" onClick={onToggle}>{c.active ? "Tắt" : "Bật"}</Button>
        <Button size="sm" onClick={onRun}>Chạy ngay</Button>
        <Button size="sm" variant="ghost" onClick={onEdit}>Sửa</Button>
        <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => (armed ? onDelete() : setArmed(true))}>{armed ? "Bấm lần nữa" : "Xoá"}</Button>
      </footer>
    </Card>
  );
}
