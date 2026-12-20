import { useContext } from "react";
import { BadgeContext } from "@/dashboard/use-badges";
import { navigateTo } from "@/dashboard/navigation";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon, type IconName } from "@/shared/ui/icons";
import { Card } from "@/shared/ui/card";
import { openAddChannel } from "@/dashboard/add-channel";
import { hhmm, sameDay, STATUS_LABEL, type Post } from "@/features/planner/post-model";
import { openComposer } from "@/features/planner/open-composer";
import { STATUS_TEXT, accountDialog, isoDateTime, shortPlatform } from "@/dashboard/accounts";
import { levelBadge } from "./logs";
import { HealthCard } from "./health-card";

export function OverviewTab() {
  const { state } = useApp();
  const badges = useContext(BadgeContext);
  const accounts = state?.accounts ?? [];
  const today = new Date();
  const schedule = ((state?.posts ?? []) as Post[])
    .filter(p => p.scheduledAt && sameDay(new Date(p.scheduledAt), today))
    .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));
  const row = "flex items-center gap-2.5 border-b border-border/70 py-2 last:border-b-0";
  const kpis: readonly [string, string, IconName][] = [
    ["duyet", "Chờ duyệt", "today"],
    ["inbox:message", "Tin nhắn mới", "inbox"],
    ["inbox:comment", "Bình luận mới", "layers"],
    ["orchestrator", "Đang chạy", "activity"],
  ];

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <HealthCard />
      <button className="text-sm text-primary text-right hover:underline" onClick={() => navigateTo("alerts")}>Mở trung tâm cảnh báo →</button>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(([key, label, icon]) => (
          <button key={key} onClick={() => navigateTo(key)} className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border bg-card p-3 text-left shadow-sm transition-colors hover:border-primary/50 hover:bg-muted-soft md:p-5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">{label}</div>
              <div className="mt-1 text-2xl font-bold tracking-tight text-foreground">{badges[key]?.toLocaleString("vi-VN") ?? "—"}</div>
            </div>
            <div className="hidden size-10 shrink-0 sm:grid place-items-center rounded-xl bg-primary-soft text-primary">
              <Icon name={icon} size={20} />
            </div>
          </button>
        ))}
      </div>

      <div className="order-1 flex gap-3 overflow-x-auto pb-1">
        {accounts.map((a) => (
          <button
            key={a.id}
            onClick={() => accountDialog.set({ kind: "channel", id: a.id })}
            className="grid w-52 shrink-0 grid-cols-1 cursor-pointer justify-items-center gap-1.5 rounded-xl border border-border/90 bg-card p-4 shadow-sm transition-colors duration-150 hover:border-primary/45 hover:bg-muted-soft"
          >
            <AccountAvatar account={a} className="size-13 text-xl" />
            <div className="max-w-full truncate text-[13.5px] font-semibold text-foreground">{a.label}</div>
            <div className="text-xs text-muted-foreground">{shortPlatform(a.platform, state?.platforms)} · {STATUS_TEXT[a.status ?? "unknown"] || STATUS_TEXT.unknown}</div>
          </button>
        ))}
        <button
          onClick={openAddChannel}
          className="grid min-h-[132px] w-40 shrink-0 cursor-pointer place-content-center justify-items-center gap-1.5 rounded-xl border border-dashed border-input bg-card/60 p-4 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:border-primary hover:bg-primary-soft hover:text-accent"
        >
          <Icon name="plus" size={20} />
          <span>Thêm kênh</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="m-0 text-[14px] font-semibold tracking-tight text-foreground">Lịch đăng hôm nay · {schedule.length}</h3>
            <button type="button" className="cursor-pointer text-xs font-semibold text-primary hover:underline" onClick={() => navigateTo("calendar")}>Mở lịch</button>
          </div>
          <div className="max-h-72 overflow-auto">
            {schedule.map(post => (
              <button key={post.id} className={`${row} w-full cursor-pointer text-left hover:bg-muted-soft`} onClick={() => openComposer({ postId: post.id })}>
                <span className="font-mono text-xs">{hhmm(new Date(post.scheduledAt!))}</span>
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
            <h3 className="m-0 text-[14px] font-semibold tracking-tight text-foreground">Hoạt động gần đây</h3>
            <button type="button" className="cursor-pointer text-xs font-semibold text-primary transition-colors hover:text-accent hover:underline" onClick={() => navigateTo("logs")}>Mở nhật ký</button>
          </div>
          <div className="max-h-72 overflow-auto">
            {(state?.logs ?? []).slice(0, 12).map((l) => (
              <div key={l.id} className={row}>
                {levelBadge(l.level)}
                <span className="min-w-0 flex-1 break-words text-[13px]">{l.message}</span>
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{isoDateTime(l.at, true)}</span>
              </div>
            ))}
            {!state?.logs.length && <div className="py-8 text-center text-xs text-muted-foreground">Chưa có hoạt động</div>}
          </div>
        </Card>
      </div>

      <details open={accounts.length === 0} className="order-2 rounded-xl border bg-card p-4">
        <summary className="mb-2 cursor-pointer text-sm font-semibold">Bắt đầu nhanh</summary>
        <ol className="m-0 ml-5 list-decimal space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
          <li>Chưa có extension? <a className="font-semibold text-primary hover:text-accent hover:underline" href="/channelcue-extension.zip" download>Tải tiện ích ChannelCue</a>, giải nén rồi vào <code>chrome://extensions</code> → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén.</li>
          <li>Mở tiện ích trên Chrome → đăng nhập Facebook / TikTok / Zalo → bấm <b className="font-semibold text-foreground">Đồng bộ tài khoản</b>.</li>
          <li>Hoặc dán cookie thủ công ở tab <b className="font-semibold text-foreground">Tài khoản</b> (Facebook/FB, TikTok, Zalo).</li>
          <li>Vào <b className="font-semibold text-foreground">Tính năng</b> → chọn platform → chọn operation → chạy với 1 tài khoản.</li>
          <li>Tạo <b className="font-semibold text-foreground">Hàng đợi</b> để chạy nhiều tài khoản / nhiều nội dung, có hẹn giờ.</li>
        </ol>
      </details>
    </div>
  );
}
