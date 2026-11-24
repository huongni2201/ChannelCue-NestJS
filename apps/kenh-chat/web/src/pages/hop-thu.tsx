import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import type { Cuoc, TheKhach, Tin } from "@/lib/types";
import { KENH, cn, gioNgan, tenCuoc } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { bao } from "@/components/ui/toast";

const LOC = [["", "Tất cả"], ["chua", "Chưa đọc"], ["tay", "Đang trả lời tay"], ["cuatoi", "Của tôi"], ["chuagiao", "Chưa giao"], ["xong", "Đã xong"]] as const;
const NHAN: Record<string, string> = { khach: "", bot: "🤖 Bot", nhan_vien: "👤", loi: "⚠ Chưa gửi tới khách", ghi_chu: "📝 Ghi chú nội bộ" };
const BONG: Record<string, string> = {
  khach: "self-start rounded-bl-sm border bg-card",
  bot: "self-end rounded-br-sm bg-primary-soft",
  nhan_vien: "self-end rounded-br-sm bg-primary text-primary-foreground",
  loi: "self-end rounded-br-sm border border-destructive-border bg-destructive-soft text-[13px] text-destructive",
  ghi_chu: "max-w-[85%] self-center border border-dashed border-warning bg-note text-[13px]",
};

const mangThe = (t: string[] | string | undefined): string[] => (Array.isArray(t) ? t : JSON.parse(t || "[]"));

function Av({ c, to }: { c: Pick<Cuoc, "kenh" | "ten">; to?: boolean }) {
  const [ten, mau, chu] = KENH[c.kenh] || ["?", "#888", "?"];
  return (
    <div className={cn("relative grid shrink-0 place-items-center rounded-full font-bold text-white", to ? "size-10" : "size-[38px]")} style={{ background: mau }}>
      {(c.ten || ten).trim().charAt(0).toUpperCase()}
      <i title={ten} className="absolute -bottom-[3px] -right-[3px] grid h-4 min-w-4 place-items-center rounded-lg border-2 border-card px-0.5 text-[8px] not-italic" style={{ background: mau }}>{chu}</i>
    </div>
  );
}

function TheNho({ ids, the }: { ids: string[]; the: TheKhach[] }) {
  return <>{ids.map((id) => the.find((t) => t.id === id)).filter((t): t is TheKhach => !!t).map((t) =>
    <span key={t.id} className="mr-[3px] mt-0.5 inline-block rounded-full px-[7px] text-[11px] font-semibold leading-[17px] text-white" style={{ background: t.mau }}>{t.ten}</span>)}</>;
}

// Khách nhắn mà chưa ai (bot hay người) trả lời quá 5 phút → nhãn đỏ "chờ …".
function ChoLau({ c }: { c: Cuoc }) {
  if (c.vai_cuoi !== "khach" || c.xong) return null;
  const p = Math.floor((Date.now() - c.luc) / 60e3);
  if (p < 5) return null;
  return <><span className="inline-block text-[11px] font-semibold text-destructive" title="Khách đang chờ trả lời">chờ {p < 60 ? p + "p" : p < 1440 ? Math.floor(p / 60) + "g" : Math.floor(p / 1440) + "n"}</span><br /></>;
}

interface Chat { cuoc: Cuoc & { the: string }; tin: Tin[] }

export function HopThu({ chon, setChon, chuong, dongChuong }: { chon: string | null; setChon: (k: string | null) => void; chuong: boolean; dongChuong: () => void }) {
  const { tt, nv, the, mau, toi, tick, taiTrangThai } = useApp();
  const [ds, setDs] = useState<Cuoc[]>([]);
  const [loc, setLoc] = useState("");
  const [theLoc, setTheLoc] = useState("");
  const [tim, setTim] = useState("");
  const [chat, setChat] = useState<Chat | null>(null);
  const [nho, setNho] = useState("");
  const [tomNho, setTomNho] = useState("· chưa có");
  const [traLoi, setTraLoi] = useState("");
  const [laGhiChu, setLaGhiChu] = useState(false);
  const [dangGui, setDangGui] = useState(false);
  const [gyChon, setGyChon] = useState(0);
  const [gyDong, setGyDong] = useState(false);
  const timRef = useRef(tim); timRef.current = tim;
  const chonRef = useRef(chon); chonRef.current = chon;
  const nhoEl = useRef<HTMLTextAreaElement>(null);
  const nhoKhoa = useRef<string | null>(null);
  const dsTin = useRef<HTMLDivElement>(null);
  const cuonXuong = useRef(true);

  const taiDs = useCallback(async () => {
    try { setDs(await goi<Cuoc[]>("/api/hop-thu?tim=" + encodeURIComponent(timRef.current.trim()))); } catch { /* giữ danh sách cũ */ }
  }, []);

  const moCuoc = useCallback(async (khoa: string, giuCuon = false) => {
    let j;
    try { j = await goi<{ cuoc?: Chat["cuoc"]; tin: Tin[]; nho?: Record<string, string> }>("/api/hop-thu/tin?khoa=" + encodeURIComponent(khoa)); }
    catch (e) { bao((e as Error).message); setChat(null); setChon(null); return taiDs(); }
    const dong = Object.entries(j.nho || {}).map(([k, v]) => `${k}: ${v}`);
    setTomNho(dong.length ? "· " + dong.slice(0, 3).join(" · ") : "· chưa có");
    if (document.activeElement !== nhoEl.current && (!giuCuon || nhoKhoa.current !== khoa)) { setNho(dong.join("\n")); nhoKhoa.current = khoa; }
    if (!j.cuoc) return;
    const el = dsTin.current;
    cuonXuong.current = !giuCuon || !el || el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setChat({ cuoc: j.cuoc, tin: j.tin });
    taiDs();
  }, [setChon, taiDs]);

  useLayoutEffect(() => { if (cuonXuong.current && dsTin.current) dsTin.current.scrollTop = dsTin.current.scrollHeight; }, [chat]);
  useEffect(() => { if (chon) moCuoc(chon); else setChat(null); }, [chon, moCuoc]);
  useEffect(() => { const h = setTimeout(taiDs, 250); return () => clearTimeout(h); }, [tim, taiDs]);
  useEffect(() => { if (tick) (chonRef.current ? moCuoc(chonRef.current, true) : taiDs()); }, [tick, moCuoc, taiDs]);

  const hien = useMemo(() => ds.filter((c) => (!theLoc || mangThe(c.the).includes(theLoc)) && (loc === "xong" ? c.xong : !c.xong) &&
    (!loc || loc === "xong" || (loc === "chua" ? c.chua_doc > 0 : loc === "tay" ? c.tiepQuan : loc === "cuatoi" ? c.giao === toi.id : !c.giao))), [ds, theLoc, loc, toi.id]);

  const viec = async (duong: string, than: unknown, tbao: string, giuCuon = false) => {
    try { await goi(duong, than); if (chon) await moCuoc(chon, giuCuon); if (tbao) bao(tbao); } catch (e) { bao((e as Error).message); }
  };

  const gui = async () => {
    const chu = traLoi.trim();
    if (!chu || !chon || dangGui) return;
    setDangGui(true); setTraLoi("");
    try {
      await goi(laGhiChu ? "/api/hop-thu/ghi-chu" : "/api/hop-thu/gui", { khoa: chon, chu });
      await moCuoc(chon);
      bao(laGhiChu ? "Đã lưu ghi chú — khách không thấy" : "Đã gửi — bot nghỉ cuộc này 2 giờ");
    } catch (e) { setTraLoi((cu) => cu || chu); bao((e as Error).message); }
    setDangGui(false);
  };

  // Câu mẫu: ô trả lời bắt đầu bằng "/" → hiện danh sách khớp tên tắt hoặc nội dung.
  const goiY = useMemo(() => {
    const m = /^\/(\S*)$/.exec(traLoi);
    if (!m || gyDong) return [];
    const q = m[1].toLowerCase();
    return mau.filter((x) => x.tat.toLowerCase().includes(q) || x.chu.toLowerCase().includes(q)).slice(0, 8);
  }, [traLoi, mau, gyDong]);
  const gy = Math.min(gyChon, Math.max(0, goiY.length - 1));
  const chonGoiY = (i: number) => { if (goiY[i]) { setTraLoi(goiY[i].chu); setGyDong(true); } };

  const phim = (e: React.KeyboardEvent) => {
    const ne = e.nativeEvent;
    if (goiY.length && ["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(e.key) && !ne.isComposing) {
      e.preventDefault();
      if (e.key === "ArrowDown") setGyChon((gy + 1) % goiY.length);
      else if (e.key === "ArrowUp") setGyChon((gy - 1 + goiY.length) % goiY.length);
      else if (e.key === "Escape") setGyDong(true);
      else chonGoiY(gy);
      return;
    }
    // Bộ gõ tiếng Việt có thể bắn Enter hai lần (một lần lúc chốt chữ).
    if (e.key !== "Enter" || e.shiftKey || ne.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!e.repeat) gui();
  };

  const c = chat?.cuoc;
  const tay = !!c && c.tiep_quan_den > Date.now();
  const coThe = c ? mangThe(c.the) : [];
  const cuaToi = c?.giao === toi.id;
  const tenNv = (id: string) => nv.find((x) => x.id === id)?.ten || "nhân viên đã xoá";
  const moChat = !!chat;

  return (
    <section className="grid h-screen md:grid-cols-[340px_1fr] max-md:h-[calc(100vh-62px)]">
      <div className={cn("flex min-h-0 flex-col border-r bg-card", moChat && "max-md:hidden")}>
        <div className="px-3.5 pb-2.5 pt-4">
          <h1 className="text-[21px] font-bold tracking-tight">Hộp thư</h1>
          <Input value={tim} onChange={(e) => setTim(e.target.value)} placeholder="Tìm tên khách hoặc nội dung…" aria-label="Tìm cuộc chat" />
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc">
            {LOC.filter(([k]) => k !== "cuatoi" || toi.vai === "nv").map(([k, ten]) =>
              <button key={k} aria-pressed={loc === k} onClick={() => setLoc(k)}
                className={cn("rounded-full border px-2.5 py-0.5 text-[13px]", loc === k && "border-primary bg-primary-soft font-semibold text-primary")}>{ten}</button>)}
            <Select value={theLoc} onChange={(e) => setTheLoc(e.target.value)} aria-label="Lọc theo thẻ" className="w-auto rounded-full px-1.5 py-0.5 text-[13px]">
              <option value="">Mọi thẻ</option>{the.map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
            </Select>
            <button aria-pressed={chuong} onClick={dongChuong} title="Kêu một tiếng khi có tin khách mới"
              className={cn("rounded-full border px-2.5 py-0.5 text-[13px]", chuong && "border-primary bg-primary-soft font-semibold text-primary")}>🔔 Báo tin</button>
          </div>
        </div>
        <ul className="m-0 flex-1 list-none overflow-auto p-0">
          {hien.map((x) => (
            <li key={x.khoa}>
              <button onClick={() => setChon(x.khoa)} aria-current={x.khoa === chon}
                className={cn("grid w-full grid-cols-[38px_1fr_auto] items-center gap-2.5 border-b px-3.5 py-[11px] text-left hover:bg-background", x.khoa === chon && "bg-primary-soft")}>
                <Av c={x} />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{tenCuoc(x)}</div>
                  <TheNho ids={mangThe(x.the)} the={the} />
                  <div className={cn("truncate text-[13px]", x.chua_doc ? "font-semibold" : "text-muted-foreground")}>{x.tiepQuan ? "✋ " : ""}{x.tin_cuoi}</div>
                  {x.giao && toi.vai === "chu" && <div className="text-[11px] text-muted-foreground">👤 {tenNv(x.giao)}</div>}
                </div>
                <div className="text-right text-[11px] tabular-nums text-muted-foreground">
                  <ChoLau c={x} />{gioNgan(x.luc)}
                  {x.chua_doc > 0 && <><br /><b className="mt-1 inline-block rounded-full bg-destructive px-1.5 text-white">{x.chua_doc}</b></>}
                </div>
              </button>
            </li>
          ))}
          {!hien.length && <li className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
            {ds.length ? "Không có cuộc nào khớp bộ lọc." : "Chưa có tin nhắn. Kết nối kênh ở mục Kết nối, khách nhắn là thấy ở đây."}</li>}
        </ul>
      </div>

      <div className={cn("flex min-h-0 flex-col bg-background", !moChat && "max-md:hidden")}>
        {!c ? (
          <div className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
            <p className="m-0 text-[28px]" aria-hidden>💬</p>
            <p>Chọn một cuộc chat để xem. Tin của khách trên Zalo, Fanpage, Telegram đều về đây — bot trả lời tự động, bạn vào trả lời tay bất cứ lúc nào.</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-3 border-b bg-card px-[18px] py-3">
              <Button size="sm" className="md:hidden" aria-label="Quay lại danh sách" onClick={() => { setChon(null); taiDs(); }}>←</Button>
              <Av c={c} to />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{tenCuoc(c)}</div>
                <div className="text-[13px] text-muted-foreground">{(KENH[c.kenh]?.[0] || c.kenh) + (c.loai === "nhom" ? " · nhóm" : "")}</div>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2 text-[13px]">
                <Badge variant={tay ? "default" : "ok"}>{tay ? `✋ Bạn đang trả lời · bot nghỉ ${Math.max(1, Math.round((c.tiep_quan_den - Date.now()) / 60000))} phút` : "🤖 Bot đang trả lời"}</Badge>
                {toi.vai === "chu" && nv.length > 0 && (
                  <Select className="w-auto px-1.5 py-1" aria-label="Giao cuộc cho" value={c.giao || ""}
                    onChange={(e) => viec("/api/hop-thu/giao", { khoa: c.khoa, nv: e.target.value || null }, e.target.value ? "Đã giao cho " + tenNv(e.target.value) : "Đã bỏ giao")}>
                    <option value="">Chưa giao</option>
                    {nv.map((n) => <option key={n.id} value={n.id}>👤 {n.ten}</option>)}
                    {c.giao && !nv.some((n) => n.id === c.giao) && <option value={c.giao}>nhân viên đã xoá</option>}
                  </Select>
                )}
                {toi.vai === "nv" && <Button size="sm" onClick={() => viec("/api/hop-thu/giao", { khoa: c.khoa, nv: cuaToi ? null : toi.id }, cuaToi ? "Đã trả về Chưa giao" : "Cuộc này là của bạn")}>{cuaToi ? "Trả về chưa giao" : "Nhận cuộc này"}</Button>}
                <Button size="sm" onClick={() => viec("/api/hop-thu/tiep-quan", { khoa: c.khoa, bat: !tay }, "")}>{tay ? "Trả lại cho bot" : "Tôi trả lời"}</Button>
                <Button size="sm" onClick={() => viec("/api/hop-thu/xong", { khoa: c.khoa, xong: !c.xong }, c.xong ? "Đã mở lại" : "Đã xong — khách nhắn lại sẽ tự mở")}>{c.xong ? "↺ Mở lại" : "✓ Xong"}</Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 border-b bg-card px-[18px] py-1.5" role="group" aria-label="Thẻ khách">
              {the.map((t) => { const on = coThe.includes(t.id); return (
                <button key={t.id} aria-pressed={on} className="rounded-full border px-2.5 py-0.5 text-xs" style={on ? { background: t.mau, color: "#fff", borderColor: "transparent" } : { color: t.mau }}
                  onClick={() => viec("/api/hop-thu/the", { khoa: c.khoa, the: on ? coThe.filter((x) => x !== t.id) : [...coThe, t.id] }, "", true)}>{on ? "✓ " : "+ "}{t.ten}</button>); })}
            </div>
            <details className="border-b bg-card px-[18px] py-2">
              <summary className="cursor-pointer text-[13px] text-muted-foreground">🧠 Ghi nhớ về khách <span>{tomNho}</span></summary>
              <p className="my-1.5 text-[13px] text-muted-foreground">Bot tự ghi SĐT, email, tên, địa chỉ khi khách nhắn và dùng ở mọi lượt sau. Mỗi dòng <code>Mục: nội dung</code>.</p>
              <Textarea ref={nhoEl} className="min-h-[70px]" value={nho} onChange={(e) => setNho(e.target.value)} placeholder={"Tên: Chị Lan\nSĐT: 0901234567\nGhi chú: khách sỉ, hay mua cây lớn"} />
              <div className="mt-1.5"><Button size="sm" onClick={async () => {
                const m = Object.fromEntries(nho.split("\n").map((d) => d.split(":")).filter((x) => x.length >= 2 && x[0].trim()).map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
                nhoEl.current?.blur(); await viec("/api/hop-thu/ghi-nho", { khoa: c.khoa, nho: m }, "Đã lưu ghi nhớ");
              }}>Lưu ghi nhớ</Button></div>
            </details>
            <div ref={dsTin} aria-live="polite" className="flex flex-1 flex-col gap-2 overflow-auto p-[18px]">
              {chat.tin.map((t, i) => (
                <div key={i} className={cn("max-w-[min(560px,80%)] whitespace-pre-wrap break-words rounded-[14px] px-3 py-2 text-[14.5px]", BONG[t.vai])}>
                  {t.chu}
                  <small className="mt-[3px] block text-[11px] opacity-75">{NHAN[t.vai] ? NHAN[t.vai] + " · " : ""}{gioNgan(t.luc)}{t.nguon ? " · " + t.nguon : ""}</small>
                </div>
              ))}
            </div>
            <div className="relative flex gap-2 border-t bg-card px-3.5 py-2.5">
              {goiY.length > 0 && (
                <ul role="listbox" className="absolute inset-x-3 bottom-full m-0 max-h-[220px] list-none overflow-auto rounded-[10px] border bg-card p-1 shadow-lg">
                  {goiY.map((x, i) => (
                    <li key={i} role="option" aria-selected={i === gy} onMouseDown={(e) => { e.preventDefault(); chonGoiY(i); }}
                      className={cn("cursor-pointer rounded-md px-2.5 py-1.5 text-[13px] hover:bg-primary-soft", i === gy && "bg-primary-soft")}><b>/{x.tat}</b> — {x.chu.slice(0, 90)}</li>
                  ))}
                </ul>
              )}
              <label className="flex cursor-pointer flex-col items-center gap-0.5 text-[11px] text-muted-foreground" title="Ghi chú nội bộ: khách không thấy">
                <input type="checkbox" className="accent-primary" checked={laGhiChu} onChange={(e) => setLaGhiChu(e.target.checked)} />Ghi chú
              </label>
              <Textarea className={cn("h-11 min-h-11", laGhiChu && "bg-note")} value={traLoi} aria-label="Nội dung trả lời"
                onChange={(e) => { setTraLoi(e.target.value); setGyChon(0); setGyDong(false); }} onKeyDown={phim}
                placeholder="Trả lời khách… gõ / để chèn câu mẫu (Enter gửi, Shift+Enter xuống dòng)" />
              <Button variant="default" disabled={dangGui} onClick={gui}>Gửi</Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
