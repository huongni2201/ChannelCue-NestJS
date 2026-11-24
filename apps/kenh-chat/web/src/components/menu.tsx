import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/input";
import { bao } from "@/components/ui/toast";
import { toConfig } from "@/lib/draft";

const MUC: ({ id: string; bieu: string; ten: string } | { nhom: string })[] = [
  { id: "hopthu", bieu: "💬", ten: "Hộp thư" }, { id: "ketnoi", bieu: "🔌", ten: "Kết nối" },
  { nhom: "🧠 Bộ não của bot" },
  { id: "tailieu", bieu: "📚", ten: "Tài liệu" }, { id: "hoc", bieu: "🎓", ten: "Bot tự học" }, { id: "cachtraloi", bieu: "⚙️", ten: "Cách trả lời" },
  { nhom: "" },
  { id: "thu", bieu: "🧪", ten: "Thử bot" }, { id: "nhanvien", bieu: "👥", ten: "Nhân viên" }, { id: "khachhang", bieu: "👤", ten: "Khách hàng" }, { id: "themau", bieu: "🏷️", ten: "Thẻ & câu mẫu" },
];

const nutNav = "relative flex w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left hover:bg-background max-md:min-w-16 max-md:flex-col max-md:gap-0.5 max-md:px-2 max-md:py-1.5 max-md:text-[11px]";

export function Menu({ trang, vaoTrang, tick }: { trang: string; vaoTrang: (t: string) => void; tick: number }) {
  const { tt, toi, draft, taiTrangThai } = useApp();
  const laNv = toi.vai === "nv";
  const [demHoc, setDemHoc] = useState(0);

  // Số mục chờ duyệt ở "Bot tự học": nạp lại theo nhịp 5 giây, chỉ chủ shop mới thấy.
  useEffect(() => {
    if (laNv) return;
    goi<{ cho: unknown[]; thieu: unknown[] }>("/api/hoc").then((j) => setDemHoc(j.cho.length + j.thieu.length)).catch(() => {});
  }, [laNv, tick, trang]);

  const k = tt.kenh;
  const batTat = async (bat: boolean) => {
    if (!draft) return;
    try { await goi("/api/cau-hinh", toConfig({ ...draft, bat }, tt)); await taiTrangThai(true); bao(bat ? "Bot đã bật" : "Bot đã tắt — tin vẫn về hộp thư"); }
    catch (e) { bao((e as Error).message); }
  };

  return (
    <nav aria-label="Menu" className="flex min-h-0 flex-col gap-1 overflow-y-auto border-border bg-card p-1.5 max-md:order-2 max-md:flex-row max-md:overflow-x-auto max-md:border-t md:border-r md:px-3 md:py-[18px]">
      <div className="px-2.5 pb-3.5 text-[17px] font-bold max-md:hidden">Kênh Chat<small className="block text-xs font-normal text-muted-foreground">Chatbot AI · ChannelCue</small></div>
      {!laNv && <>
        <button type="button" className={nutNav} onClick={() => (location.href = "/bang/#/van-phong-3d")}><span aria-hidden>🏢</span>Văn phòng công ty</button>
        <button type="button" className={nutNav} onClick={() => (location.href = "/bang/")}><span aria-hidden>📊</span>Quản lý (việc, kho, đơn)</button>
      </>}
      {MUC.map((m, i) => "nhom" in m
        ? (laNv ? null : m.nhom
          ? <div key={i} className="mx-2.5 mb-0.5 mt-3 text-[11px] font-bold uppercase tracking-wider text-accent max-md:hidden">{m.nhom}</div>
          : <div key={i} className="mx-2.5 my-1.5 border-t max-md:hidden" />)
        : (laNv && m.id !== "hopthu" ? null :
          <button key={m.id} type="button" className={cn(nutNav, trang === m.id && "bg-primary-soft font-semibold text-primary shadow-[inset_3px_0_0_var(--primary)]")}
            aria-current={trang === m.id ? "page" : undefined} onClick={() => vaoTrang(m.id)}>
            <span aria-hidden>{m.bieu}</span>{m.ten}
            {((m.id === "hopthu" && tt.chuaDoc > 0) || (m.id === "hoc" && demHoc > 0)) &&
              <span className="ml-auto rounded-full bg-destructive px-[7px] py-px text-[11px] font-bold text-white max-md:absolute max-md:right-1 max-md:top-0 max-md:ml-0">{m.id === "hopthu" ? tt.chuaDoc : demHoc}</span>}
          </button>))}
      <div className={cn("mt-auto p-2.5 text-xs text-muted-foreground max-md:hidden", laNv && "max-md:ml-auto max-md:flex max-md:items-center max-md:gap-2 max-md:p-0 max-md:px-1.5")}>
        {laNv && <div className="mb-2 text-foreground max-md:mb-0">👤 {toi.ten}</div>}
        {!laNv && <>
          <Checkbox className="text-sm text-foreground" checked={tt.cauHinh.bat} onChange={(e) => batTat(e.target.checked)}>Bot đang bật</Checkbox>
          <div className="mt-2 flex flex-col items-start gap-1">
            {([["Zalo", k.zalo], ["Zalo OA", k.zaloOA], ["Fanpage", k.facebook], ["Telegram", k.telegram]] as const).map(([ten, v]) =>
              <Badge key={ten} variant={v === "đang chạy" ? "ok" : "default"} title={v}>{ten}</Badge>)}
          </div>
        </>}
        <Button size="sm" className="mt-2.5" onClick={async () => { try { await goi("/api/dang-xuat", {}); } catch { /* đã hết phiên */ } location.reload(); }}>Đăng xuất</Button>
      </div>
    </nav>
  );
}
