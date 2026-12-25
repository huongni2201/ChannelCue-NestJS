import { useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, type SheetLink } from "./api";

const KINDS = { sanPham: "Hàng hoá (tên, giá, tồn)", lienHe: "Khách hàng (tên, SĐT)" } as const;

/** Nối Google Sheet: nhập ngay, sau đó máy chủ tự kéo lại mỗi 5 phút. */
export function SheetCard() {
  const sheets = useRemote(api.sheets.list);
  const [link, setLink] = useState("");
  const [kind, setKind] = useState<SheetLink["loai"]>("sanPham");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");   // mã hiện ra khi không sao chép được

  const copyScript = () => run(async () => {
    const { script, tamThoi } = await api.sheets.script(kind);
    const warning = tamThoi ? ". Địa chỉ app là tạm: mở lại app thì phải lấy mã mới" : "";
    try { await navigator.clipboard.writeText(script); setManual(""); return "Đã sao chép mã" + warning; }
    catch { setManual(script); return "Không sao chép được, bôi đen mã bên dưới" + warning; }
  });

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try { toast(await work()); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); sheets.reload(); }
  };
  const load = (sheet: SheetLink, confirmDelete = false) => run(async () => {
    const { so, giaTrong } = await api.sheets.add(sheet, confirmDelete);
    setLink("");
    return `Đã nhập ${so} dòng` + (giaTrong ? `, ${giaTrong} ô giá trống (bot sẽ không báo giá các mã đó)` : "");
  });

  return (
    <Card className="mt-3.5">
      <Field label="Google Sheet (đã chia sẻ “Bất kỳ ai có đường liên kết”)"><Input placeholder="https://docs.google.com/spreadsheets/d/…" value={link} onChange={(e) => setLink(e.target.value)} /></Field>
      <Field label="Loại bảng">
        <Select value={kind} onChange={(e) => setKind(e.target.value as SheetLink["loai"])}>
          {Object.entries(KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
      <div className="mt-3"><Button variant="default" disabled={busy || !link.trim()} onClick={() => load({ link: link.trim(), loai: kind })}>Nối và nhập</Button></div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <span className="min-w-0 flex-1">Sheet không muốn chia sẻ công khai: dán mã vào Tiện ích mở rộng → Apps Script, rồi chạy hàm <code>install</code> một lần. Không chia sẻ mã vì có khoá của app.</span>
        <Button size="sm" disabled={busy} onClick={copyScript}>Lấy mã cho Sheet riêng tư</Button>
      </div>
      {manual && <textarea readOnly aria-label="Mã Apps Script để sao chép" className="mt-2 h-40 w-full rounded-lg border bg-muted p-2 font-mono text-xs" value={manual} onFocus={(e) => e.currentTarget.select()} />}
      {(sheets.data ?? []).map((sheet) => (
        <div key={sheet.loai + sheet.link} className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="min-w-0 flex-1 truncate" title={sheet.link}>{KINDS[sheet.loai]}: {sheet.link}</span>
          <Button size="sm" disabled={busy} onClick={() => load(sheet)}>Nhập lại</Button>
          {sheet.loi?.includes("chưa xoá") && <Button size="sm" disabled={busy} onClick={() => confirm("Xoá các dòng không còn trên Sheet?") && load(sheet, true)}>Đồng ý xoá</Button>}
          <Button size="sm" disabled={busy} onClick={() => run(async () => { await api.sheets.remove(sheet); return "Đã gỡ, dữ liệu đã nhập vẫn giữ"; })}>Gỡ</Button>
          {sheet.loi && <span className="w-full text-destructive">{sheet.loi}</span>}
          {!!sheet.giaTrong && <span className="w-full text-muted-foreground">{sheet.giaTrong} ô giá trống: bot không báo giá các mã đó.</span>}
        </div>
      ))}
    </Card>
  );
}
