import { useContext } from "react";
import { BadgeContext } from "@/dashboard/use-badges";
import { navigateTo } from "@/dashboard/navigation";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon } from "@/shared/ui/icons";
import { Stats } from "@/shared/ui/stats";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { openAddChannel } from "@/dashboard/add-channel";
import { hhmm, sameDay, STATUS_LABEL, type Post } from "@/features/planner/post-model";
import { openComposer } from "@/features/planner/open-composer";
import { STATUS_TEXT, accountDialog, isoDateTime } from "@/dashboard/accounts";
import { levelBadge } from "./logs";
import { HealthCard } from "./health-card";

const KPIS = [["approvals", "Chờ duyệt"], ["inbox:message", "Tin nhắn mới"], ["inbox:comment", "Bình luận mới"], ["orchestrator", "Đang chạy"]] as const;

export function OverviewTab() {
  const { state } = useApp();
  const badges = useContext(BadgeContext);
  const accounts = state?.accounts ?? [];
  const today = new Date();
  const schedule = ((state?.posts ?? []) as Post[])
    .filter(p => p.scheduledAt && sameDay(new Date(p.scheduledAt), today))
    .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));
  const row = "flex items-center gap-2.5 border-b border-border/70 py-2 last:border-b-0";
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <HealthCard />
      <Stats className="max-sm:grid-cols-2" items={KPIS.map(([key, label]) => [label, badges[key]?.toLocaleString("vi-VN") ?? "—", badges[key] ? "info" : "", () => navigateTo(key)])} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold tracking-tight text-foreground">Lịch đăng hôm nay · {schedule.length}</h3>
            <button type="button" className="cursor-pointer text-xs font-semibold text-primary hover:underline" onClick={() => navigateTo("calendar")}>Mở lịch</button>
          </div>
          <div className="max-h-72 overflow-auto">
            {schedule.map(post => (
              <button key={post.id} className={`${row} w-full cursor-pointer text-left hover:bg-muted-soft`} onClick={() => openComposer({ postId: post.id })}>
                <span className="text-xs">{hhmm(new Date(post.scheduledAt!))}</span>
                <span className="min-w-0 flex-1 truncate">{post.content || post.link || "Bài có tệp đính kèm"}</span>
                <span className={post.status === "failed" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{STATUS_LABEL[post.status] ?? post.status}</span>
              </button>
            ))}
            {!schedule.length && <div className="py-8 text-center text-sm text-muted-foreground">
              {state ? "Hôm nay chưa có bài hẹn giờ" : "Đang tải lịch…"}
            </div>}
          </div>
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold tracking-tight text-foreground">Hoạt động gần đây</h3>
            <span className="flex gap-3">
              <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => navigateTo("alerts")}>Mở cảnh báo</button>
              <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => navigateTo("logs")}>Mở nhật ký</button>
            </span>
          </div>
          <div className="max-h-72 overflow-auto">
            {(state?.logs ?? []).slice(0, 12).map((l) => (
              <div key={l.id} className={row}>
                {levelBadge(l.level)}
                <span className="min-w-0 flex-1 break-words text-[13px]">{l.message}</span>
                <span className="whitespace-nowrap text-xs text-muted-foreground">{isoDateTime(l.at, true)}</span>
              </div>
            ))}
            {!state?.logs.length && <div className="py-8 text-center text-sm text-muted-foreground">Chưa có hoạt động</div>}
          </div>
        </Card>
      </div>

      {/* Màn hình rộng đã có danh sách kênh ở thanh bên. */}
      <Card className="md:hidden">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="m-0 text-sm font-semibold">Kênh</h3>
          <Button size="sm" onClick={openAddChannel}><Icon name="plus" size={15} />Thêm kênh</Button>
        </div>
        {accounts.map((a) => (
          <button key={a.id} type="button" onClick={() => accountDialog.set({ kind: "channel", id: a.id })} className={`${row} w-full text-left`}>
            <AccountAvatar account={a} />
            <span className="min-w-0 flex-1 truncate font-medium">{a.label}</span>
            <span className={a.status === "bad" || a.status === "blocked" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{STATUS_TEXT[a.status ?? "unknown"] || STATUS_TEXT.unknown}</span>
          </button>
        ))}
        {state && !accounts.length && <p className="py-3 text-muted-foreground">Chưa có kênh nào.</p>}
      </Card>

      <details open={!!state && accounts.length === 0} className="rounded-xl border bg-card p-4">
        <summary className="mb-2 cursor-pointer text-sm font-semibold">Bắt đầu nhanh</summary>
        <ol className="m-0 ml-5 list-decimal space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
          <li>Bấm <b className="font-semibold text-foreground">Thêm kênh</b> → chọn Facebook / TikTok / Zalo → <b className="font-semibold text-foreground">Thêm</b>.</li>
          <li>Ở tab <b className="font-semibold text-foreground">Tài khoản</b>, bấm <b className="font-semibold text-foreground">Đăng nhập</b> rồi tự đăng nhập trong cửa sổ hiện ra. Mật khẩu không được lưu.</li>
          <li>Hoặc dán cookie thủ công ở tab <b className="font-semibold text-foreground">Tài khoản</b> (Facebook/FB, TikTok, Zalo).</li>
          <li>Vào <b className="font-semibold text-foreground">Tính năng</b> → chọn nền tảng → chọn việc cần chạy → thử với 1 tài khoản.</li>
          <li>Mở <b className="font-semibold text-foreground">Hàng đợi</b> để xem nơi nào còn chờ đăng.</li>
        </ol>
      </details>
    </div>
  );
}
