import { navigateTo } from "@/dashboard/navigation";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon } from "@/shared/ui/icons";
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
  const row = "flex items-center gap-2 border-b py-1.5 last:border-b-0";
  return (
    <div className="grid gap-3.5">
      <HealthCard />
      <div className="grid grid-cols-3 gap-3">
        {([[accounts.length, "Kênh"], [opCount, "Tính năng"], [state?.stats?.total ?? 0, "Lần chạy gần đây"]] as const).map(([n, label]) => (
          <Card key={label} className="p-3.5 md:p-4"><div className="text-2xl font-semibold tracking-tight">{n}</div><div className="text-xs text-muted-foreground">{label}</div></Card>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {accounts.map((a) => (
          <button key={a.id} onClick={() => accountDialog.set({ kind: "channel", id: a.id })} className="grid justify-items-center gap-1 rounded-xl border bg-card p-3.5 shadow-sm transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-md">
            <AccountAvatar account={a} className="size-14 text-xl" />
            <div className="max-w-full truncate font-medium">{a.label}</div>
            <div className="text-xs text-muted-foreground">{shortPlatform(a.platform, state?.platforms)} · {STATUS_TEXT[a.status ?? "unknown"] || STATUS_TEXT.unknown}</div>
          </button>
        ))}
        <button onClick={openAddChannel} className="grid min-h-[132px] place-content-center justify-items-center gap-1.5 rounded-xl border border-dashed border-input p-3 text-muted-foreground transition-colors hover:border-primary hover:bg-primary-soft hover:text-accent"><Icon name="plus" size={22} />Thêm kênh</button>
      </div>
      <div className="grid gap-3.5 md:grid-cols-2">
        <Card>
          <div className="mb-2 flex items-center"><h3 className="m-0 text-[13px] font-semibold">Trạng thái tài khoản</h3><button type="button" className="ml-auto text-primary" onClick={() => navigateTo("accounts")}>Xem tất cả</button></div>
          <div className="max-h-72 overflow-auto">
            {accounts.slice(0, 8).map((a) => (
              <div key={a.id} className={`${row} justify-between`}>
                <div><span className="font-medium">{shortPlatform(a.platform, state?.platforms)}</span> <span className="text-muted-foreground">·</span> {a.label}</div>
                <div className="flex items-center gap-2"><StatusPill account={a} /><span className="font-mono text-xs text-muted-foreground">{(a.cookieNames ?? []).length} cookies</span></div>
              </div>
            ))}
            {!accounts.length && <div className="py-6 text-center text-muted-foreground">Chưa có tài khoản — thêm ở tab Tài khoản</div>}
          </div>
        </Card>
        <Card>
          <div className="mb-2 flex items-center"><h3 className="m-0 text-[13px] font-semibold">Hoạt động gần đây</h3><button type="button" className="ml-auto text-primary" onClick={() => navigateTo("logs")}>Mở nhật ký</button></div>
          <div className="max-h-72 overflow-auto">
            {(state?.logs ?? []).slice(0, 12).map((l) => <div key={l.id} className={row}>{levelBadge(l.level)}<span className="min-w-0 flex-1 break-words">{l.message}</span><span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{(l.at || "").slice(11, 19)}</span></div>)}
            {!state?.logs.length && <div className="py-6 text-center text-muted-foreground">Chưa có hoạt động</div>}
          </div>
        </Card>
      </div>
      <Card>
        <h3 className="mb-2 text-[13px] font-semibold">Bắt đầu nhanh</h3>
        <ol className="m-0 ml-5 list-decimal leading-8 text-muted-foreground">
          <li>Chưa có extension? <a className="font-semibold text-primary" href="/channelcue-extension.zip" download>Tải tiện ích ChannelCue</a>, giải nén rồi vào chrome://extensions → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén.</li>
          <li>Mở tiện ích trên Chrome → đăng nhập Facebook / TikTok / Zalo → bấm <b>Đồng bộ tài khoản</b>.</li>
          <li>Hoặc dán cookie thủ công ở tab <b>Tài khoản</b> (Facebook/FB, TikTok, Zalo).</li>
          <li>Vào <b>Tính năng</b> → chọn platform → chọn operation → chạy với 1 tài khoản.</li>
          <li>Tạo <b>Hàng đợi</b> để chạy nhiều tài khoản / nhiều nội dung, có hẹn giờ.</li>
        </ol>
      </Card>
    </div>
  );
}
