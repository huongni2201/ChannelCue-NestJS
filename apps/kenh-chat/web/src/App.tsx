import { useCallback, useEffect, useRef, useState } from "react";
import { AppContext } from "./app-context";
import { goi, khiHetHan } from "./lib/api";
import { fromConfig, toConfig, type Draft } from "./lib/draft";
import type { TrangThai } from "./lib/types";
import { cn, docLocal, luuLocal } from "./lib/utils";
import { Toaster, bao } from "./components/ui/toast";
import { Menu } from "./components/menu";
import { DangNhap } from "./pages/dang-nhap";
import { HopThu } from "./pages/hop-thu";
import { KetNoi } from "./pages/ket-noi";
import { TaiLieu } from "./pages/tai-lieu";
import { BotHoc } from "./pages/bot-hoc";
import { CachTraLoi } from "./pages/cach-tra-loi";
import { ThuBot } from "./pages/thu-bot";
import { NhanVien } from "./pages/nhan-vien";
import { KhachHang } from "./pages/khach-hang";
import { TheMau } from "./pages/the-mau";

const CHUONG = "kc-chuong";

export function App() {
  const [man, setMan] = useState<"cho" | "dn" | "chinh">("cho");
  const [tt, setTt] = useState<TrangThai | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [trang, setTrang] = useState(() => docLocal("kc-trang") || "hopthu");
  const [tick, setTick] = useState(0);
  const [chon, setChon] = useState<string | null>(null);
  const [chuong, setChuong] = useState(() => docLocal(CHUONG) === "1");
  const demCu = useRef<number | null>(null);
  const chuongRef = useRef(chuong);
  chuongRef.current = chuong;

  const taiTrangThai = useCallback(async (dienForm = false) => {
    const t = await goi<TrangThai>("/api/trang-thai");
    setTt(t);
    const n = t.chuaDoc || 0;
    document.title = (n ? `(${n}) ` : "") + "Kênh Chat";
    if (demCu.current !== null && n > demCu.current && chuongRef.current) keu();
    demCu.current = n;
    if (dienForm && t.toi?.vai !== "nv") setDraft(fromConfig(t.cauHinh));
    return t;
  }, []);

  const batDau = useCallback(async () => {
    const t = await taiTrangThai(true);
    setMan("chinh");
    setTrang(t.toi?.vai === "nv" ? "hopthu" : docLocal("kc-trang") || "hopthu");
  }, [taiTrangThai]);

  useEffect(() => { khiHetHan(() => setMan("dn")); batDau().catch(() => setMan("dn")); }, [batDau]);

  // Cập nhật mỗi 5 giây: tin mới, trạng thái kênh. Bản nháp form không bị ghi đè.
  useEffect(() => {
    if (man !== "chinh") return;
    const h = setInterval(() => { taiTrangThai(false).then(() => setTick((n) => n + 1)).catch(() => {}); }, 5000);
    return () => clearInterval(h);
  }, [man, taiTrangThai]);

  const set = useCallback(<K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => d && { ...d, [k]: v }), []);
  const str = (k: any) => ({ value: (draft as any)?.[k] ?? "", onChange: (e: any) => set(k, e.target.value) });
  const chk = (k: any) => ({ checked: !!(draft as any)?.[k], onChange: (e: any) => set(k, e.target.checked) });

  const luu = async () => {
    if (!draft) return;
    try { const j = await goi("/api/cau-hinh", toConfig(draft, tt)); await taiTrangThai(true); bao(j.canhBao ? "Đã lưu — " + j.canhBao : "Đã lưu"); }
    catch (e) { bao((e as Error).message); }
  };

  const vaoTrang = (t: string) => { setTrang(t); luuLocal("kc-trang", t); };

  if (man === "cho") return null;
  if (man === "dn" || !tt) return <><DangNhap onXong={() => batDau().catch(() => {})} /><Toaster /></>;

  const toi = tt.toi || { vai: "chu" as const };
  const nv = tt.nhanVien || tt.cauHinh?.nhanVien || [];
  const ctx = {
    tt, nv, the: tt.the || tt.cauHinh?.the || [], mau: tt.mau || tt.cauHinh?.mau || [], toi, tick,
    taiTrangThai, draft, set, str, chk, luu,
    moCuoc: (khoa: string) => { setChon(khoa); vaoTrang("hopthu"); },
  };

  return (
    <AppContext.Provider value={ctx}>
      <div className="grid h-screen grid-rows-[1fr_auto] md:grid-cols-[220px_1fr] md:grid-rows-1">
        <Menu trang={trang} vaoTrang={vaoTrang} tick={tick} />
        <main className="overflow-auto">
          {tt.loiGoi && <p role="alert" className="mx-6 mt-3.5 rounded-xl border border-destructive-border bg-destructive-soft px-3.5 py-3 text-destructive">⚠ {tt.loiGoi}</p>}
          {/* Hộp thư luôn mở sẵn (chỉ ẩn) để giữ cuộc đang chọn và ô đang soạn khi đổi trang. */}
          <div className={cn(trang !== "hopthu" && "hidden")}>
            <HopThu chon={chon} setChon={setChon} chuong={chuong} dongChuong={() => { const m = !chuong; setChuong(m); luuLocal(CHUONG, m ? "1" : "0"); if (m) keu(); }} />
          </div>
          {toi.vai !== "nv" && <>
            <div className={cn(trang !== "ketnoi" && "hidden")}><KetNoi /></div>
            {trang === "tailieu" && <TaiLieu />}
            {trang === "hoc" && <BotHoc />}
            {trang === "cachtraloi" && <CachTraLoi />}
            {trang === "thu" && <ThuBot />}
            {trang === "nhanvien" && <NhanVien />}
            {trang === "khachhang" && <KhachHang />}
            {trang === "themau" && <TheMau />}
          </>}
        </main>
      </div>
      <Toaster />
    </AppContext.Provider>
  );
}

function keu() {
  try {
    const ac = ((keu as any).ac ||= new AudioContext()), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.2, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.4);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.4);
  } catch { /* trình duyệt chặn âm thanh */ }
}
