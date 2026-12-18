import { navigateTo } from "@/dashboard/navigation";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon, type IconName } from "@/shared/ui/icons";
import { Card } from "@/shared/ui/card";
import { openAddChannel } from "@/dashboard/add-channel";
import { StatusPill } from "./accounts";
import { STATUS_TEXT, accountDialog, shortPlatform } from "@/dashboard/accounts";
import { levelBadge } from "./logs";
import { HealthCard } from "./health-card";

export function OverviewTab() {
  const { state, packs } = useApp();
  const accounts = state?.accounts ?? [];
  const opCount = Object.values(packs).reduce((n, p) => n + p.ops.length, 0);
  const row = "flex items-center gap-2.5 border-b border-border/70 py-2 last:border-b-0";
  const kpis: readonly [number, string, IconName][] = [
    [accounts.length, "Kênh đã kết nối", "users"],
    [opCount, "Tính năng sẵn sàng", "layers"],
    [state?.stats?.total ?? 0, "Lần chạy gần đây", "activity"],
  ];

  return (
    <div className="grid gap-4">
      <HealthCard />
      <div className="grid gap-3 sm:grid-cols-3">
        {kpis.map(([n, label, icon]) => (
          <Card key={label} className="flex items-center justify-between gap-3 p-4 md:p-5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">{label}</div>
              <div className="mt-1 text-2xl font-bold tracking-tight text-foreground">{n.toLocaleString("vi-VN")}</div>
            </div>
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
              <Icon name={icon} size={20} />
            </div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
        {accounts.map((a) => (
          <button
            key={a.id}
            onClick={() => accountDialog.set({ kind: "channel", id: a.id })}
            className="grid cursor-pointer justify-items-center gap-1.5 rounded-xl border border-border/90 bg-card p-4 shadow-sm transition-colors duration-150 hover:border-primary/45 hover:bg-muted-soft"
          >
            <AccountAvatar account={a} className="size-13 text-xl" />
            <div className="max-w-full truncate text-[13.5px] font-semibold text-foreground">{a.label}</div>
            <div className="text-xs text-muted-foreground">{shortPlatform(a.platform, state?.platforms)} · {STATUS_TEXT[a.status ?? "unknown"] || STATUS_TEXT.unknown}</div>
          </button>
        ))}
        <button
          onClick={openAddChannel}
          className="grid min-h-[132px] cursor-pointer place-content-center justify-items-center gap-1.5 rounded-xl border border-dashed border-input bg-card/60 p-4 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:border-primary hover:bg-primary-soft hover:text-accent"
        >
          <Icon name="plus" size={20} />
          <span>Thêm kênh</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="m-0 text-[14px] font-semibold tracking-tight text-foreground">Trạng thái tài khoản</h3>
            <button type="button" className="cursor-pointer text-xs font-semibold text-primary transition-colors hover:text-accent hover:underline" onClick={() => navigateTo("accounts")}>Xem tất cả</button>
          </div>
          <div className="max-h-72 overflow-auto">
            {accounts.slice(0, 8).map((a) => (
              <div key={a.id} className={`${row} justify-between`}>
                <div className="min-w-0 truncate"><span className="font-semibold text-foreground">{shortPlatform(a.platform, state?.platforms)}</span> <span className="text-muted-foreground">·</span> {a.label}</div>
                <div className="flex shrink-0 items-center gap-2"><StatusPill account={a} /><span className="font-mono text-xs text-muted-foreground">{(a.cookieNames ?? []).length} cookies</span></div>
              </div>
            ))}
            {!accounts.length && <div className="py-8 text-center text-xs text-muted-foreground">Chưa có tài khoản — thêm ở tab Tài khoản</div>}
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
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{(l.at || "").slice(11, 19)}</span>
              </div>
            ))}
            {!state?.logs.length && <div className="py-8 text-center text-xs text-muted-foreground">Chưa có hoạt động</div>}
          </div>
        </Card>
      </div>

      <Card>
        <h3 className="mb-2.5 text-[14px] font-semibold tracking-tight text-foreground">Bắt đầu nhanh</h3>
        <ol className="m-0 ml-5 list-decimal space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
          <li>Chưa có extension? <a className="font-semibold text-primary hover:text-accent hover:underline" href="/channelcue-extension.zip" download>Tải tiện ích ChannelCue</a>, giải nén rồi vào <code>chrome://extensions</code> → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén.</li>
          <li>Mở tiện ích trên Chrome → đăng nhập Facebook / TikTok / Zalo → bấm <b className="font-semibold text-foreground">Đồng bộ tài khoản</b>.</li>
          <li>Hoặc dán cookie thủ công ở tab <b className="font-semibold text-foreground">Tài khoản</b> (Facebook/FB, TikTok, Zalo).</li>
          <li>Vào <b className="font-semibold text-foreground">Tính năng</b> → chọn platform → chọn operation → chạy với 1 tài khoản.</li>
          <li>Tạo <b className="font-semibold text-foreground">Hàng đợi</b> để chạy nhiều tài khoản / nhiều nội dung, có hẹn giờ.</li>
        </ol>
      </Card>
    </div>
  );
}
