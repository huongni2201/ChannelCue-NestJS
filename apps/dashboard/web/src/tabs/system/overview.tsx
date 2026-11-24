import { useApp } from "@/app-context";
import { AccountAvatar } from "@/components/account-avatar";
import { Card } from "@/components/ui/card";
import { openAddChannel } from "@/lib/add-channel";
import { StatusPill } from "./accounts";
import { STATUS_TEXT, accountDialog, shortPlatform } from "./common";
import { levelBadge } from "./logs";

export function OverviewTab() {
  const { state, packs } = useApp();
  const accounts = state?.accounts ?? [];
  const opCount = Object.values(packs).reduce((n, p) => n + p.ops.length, 0);
  const row = "flex items-center gap-2 border-b py-1.5 last:border-b-0";
  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap gap-2.5">
        {accounts.map((a) => (
          <button key={a.id} onClick={() => accountDialog.set({ kind: "channel", id: a.id })} className="grid min-w-36 justify-items-center gap-1 rounded-xl border bg-card p-3 hover:bg-muted">
            <AccountAvatar account={a} className="size-14 text-xl" />
            <div className="max-w-[140px] truncate font-medium">{a.label}</div>
            <div className="text-xs text-muted-foreground">{shortPlatform(a.platform, state?.platforms)} · {STATUS_TEXT[a.status ?? "unknown"] || STATUS_TEXT.unknown}</div>
          </button>
        ))}
        <button onClick={openAddChannel} className="grid min-w-36 place-content-center justify-items-center gap-1 rounded-xl border border-dashed p-3 text-muted-foreground hover:bg-muted"><span className="text-xl">＋</span>Thêm kênh</button>
      </div>
      <div className="flex gap-5 text-muted-foreground">
        <span><b className="mr-1 text-foreground">{accounts.length}</b>kênh</span><span><b className="mr-1 text-foreground">{opCount}</b>tính năng</span><span><b className="mr-1 text-foreground">{state?.stats?.total ?? 0}</b>lần chạy gần đây</span>
      </div>
      <div className="grid gap-3.5 md:grid-cols-2">
        <Card>
          <div className="mb-2 flex items-center"><h3 className="m-0 text-[13.5px] font-semibold">Trạng thái tài khoản</h3><a className="ml-auto text-primary" href="#accounts">Xem tất cả</a></div>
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
          <div className="mb-2 flex items-center"><h3 className="m-0 text-[13.5px] font-semibold">Hoạt động gần đây</h3><a className="ml-auto text-primary" href="#logs">Mở nhật ký</a></div>
          <div className="max-h-72 overflow-auto">
            {(state?.logs ?? []).slice(0, 12).map((l) => <div key={l.id} className={row}>{levelBadge(l.level)}<span className="min-w-0 flex-1 break-words">{l.message}</span><span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{(l.at || "").slice(11, 19)}</span></div>)}
            {!state?.logs.length && <div className="py-6 text-center text-muted-foreground">Chưa có hoạt động</div>}
          </div>
        </Card>
      </div>
      <Card>
        <h3 className="mb-2 text-[13.5px] font-semibold">Bắt đầu nhanh</h3>
        <ol className="m-0 ml-5 list-decimal leading-8 text-muted-foreground">
          <li>Chưa có extension? <a className="font-semibold text-primary" href="https://drive.google.com/file/d/1y0ymfX8-MqtG8ZfOAy18z2cCMCR0Bl2P/view?usp=sharing" target="_blank" rel="noopener noreferrer">Tải tiện ích Chrome</a>, giải nén rồi vào chrome://extensions → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén.</li>
          <li>Mở tiện ích trên Chrome → đăng nhập Facebook / TikTok / Zalo → bấm <b>Đồng bộ tài khoản</b>.</li>
          <li>Hoặc dán cookie thủ công ở tab <b>Tài khoản</b> (Facebook/FB, TikTok, Zalo).</li>
          <li>Vào <b>Tính năng</b> → chọn platform → chọn operation → chạy với 1 tài khoản.</li>
          <li>Tạo <b>Hàng đợi</b> để chạy nhiều tài khoản / nhiều nội dung, có hẹn giờ.</li>
        </ol>
      </Card>
    </div>
  );
}
