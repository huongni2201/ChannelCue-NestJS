import { useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, type SheetLink, type SheetPreview, type SheetReport } from "./api";
import { dateTime } from "@/shared/lib/time";

const KINDS = { products: "Hàng hoá (tên, giá, tồn)", contacts: "Khách hàng (tên, SĐT)" } as const;

/** Cột đã nhận ra và những gì bị bỏ, dùng cho cả xem trước lẫn lần nhập đã lưu. */
function ReportNotes({ report, kind }: { report: SheetReport; kind: SheetLink["kind"] }) {
  const bad = report.invalidCells ?? [];
  return (
    <ul className="w-full text-muted-foreground">
      {report.columns && <li>Cột nhận ra: {Object.entries(report.columns).map(([field, header]) => `${field} = “${header}”`).join(", ")}</li>}
      {kind === "products" && report.columns && !report.columns["Tồn"] && <li>Không có cột tồn: bot chỉ nói giá, không nói còn hay hết.</li>}
      {!!report.skipped && <li>Bỏ qua {report.skipped} dòng (thiếu tên hoặc mã, dòng nhóm, dòng trùng).</li>}
      {!!report.missingPrices && <li>{report.missingPrices} ô giá trống: bot không báo giá các mã đó.</li>}
      {!!bad.length && <li className="text-destructive">{bad.length}{bad.length === 20 ? "+" : ""} ô số không đọc được: {bad.slice(0, 5).join("; ")}</li>}
    </ul>
  );
}

/** Nối Google Sheet: xem trước, nhập, sau đó máy chủ tự kéo lại mỗi 5 phút. */
export function SheetCard() {
  const sheets = useRemote(api.sheets.health);
  const [link, setLink] = useState("");
  const [kind, setKind] = useState<SheetLink["kind"]>("products");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");   // mã hiện ra khi không sao chép được
  const [preview, setPreview] = useState<{ sheet: SheetLink; data: SheetPreview } | null>(null);
  const [error, setError] = useState("");
  const reset = () => { setPreview(null); setError(""); };
  const showPreview = async (sheet: SheetLink) => {
    reset(); setBusy(true);
    try { setPreview({ sheet, data: await api.sheets.preview(sheet) }); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const copyScript = () => run(async () => {
    const { script, temporary } = await api.sheets.script(kind);
    const warning = temporary ? ". Địa chỉ app là tạm: mở lại app thì phải lấy mã mới" : "";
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
    const { count, missingPrices } = await api.sheets.add(sheet, confirmDelete);
    setLink("");
    reset();
    return `Đã nhập ${count} dòng` + (missingPrices ? `, ${missingPrices} ô giá trống (bot sẽ không báo giá các mã đó)` : "");
  });

  return (
    <Card className="mt-3.5">
      <Field className="mt-0" label="Google Sheet (đã chia sẻ “Bất kỳ ai có đường liên kết”)"><Input placeholder="https://docs.google.com/spreadsheets/d/…" value={link} disabled={busy} onChange={(e) => { setLink(e.target.value); reset(); }} /></Field>
      <Field label="Loại bảng">
        <Select value={kind} disabled={busy} onChange={(e) => { setKind(e.target.value as SheetLink["kind"]); reset(); }}>
          {Object.entries(KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
      <div className="mt-3"><Button variant="default" disabled={busy || !link.trim()} onClick={() => showPreview({ link: link.trim(), kind: kind })}>Xem trước</Button></div>
      {error && <p role="alert" className="mt-2 text-[13px] text-destructive">{error}</p>}
      {preview && (
        <div className="mt-3 grid gap-2 rounded-lg border p-3 text-[13px]">
          <b>Sẽ nhập {preview.data.count} dòng. {preview.data.sample.length} dòng đầu trên Sheet:</b>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr>{preview.data.title.map((header, i) => <th key={i} className="border-b px-2 py-1">{header}</th>)}</tr></thead>
              <tbody>{preview.data.sample.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="border-b px-2 py-1">{cell}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <ReportNotes report={preview.data} kind={preview.sheet.kind} />
          <div><Button variant="default" disabled={busy} onClick={() => load(preview.sheet)}>Nối và nhập</Button></div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <span className="min-w-[240px] flex-1">Sheet không muốn chia sẻ công khai: dán mã vào Tiện ích mở rộng → Apps Script, rồi chạy hàm <code>install</code> một lần. Không chia sẻ mã vì có khoá của app.</span>
        <Button size="sm" disabled={busy} onClick={copyScript}>Lấy mã cho Sheet riêng tư</Button>
      </div>
      {manual && <textarea readOnly aria-label="Mã Apps Script để sao chép" className="mt-2 h-40 w-full rounded-lg border bg-muted p-2 font-mono text-xs" value={manual} onFocus={(e) => e.currentTarget.select()} />}
      {(sheets.data?.sheets ?? []).map((sheet) => (
        <div key={sheet.kind + sheet.link} className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="min-w-0 flex-1 truncate" title={sheet.link}>{KINDS[sheet.kind]}: {sheet.link}</span>
          <Button size="sm" disabled={busy} onClick={() => load(sheet)}>Nhập lại</Button>
          {sheet.error?.includes("chưa xoá") && <Button size="sm" disabled={busy} onClick={() => confirm("Xoá các dòng không còn trên Sheet?") && load(sheet, true)}>Đồng ý xoá</Button>}
          <Button size="sm" disabled={busy} onClick={() => run(async () => { await api.sheets.remove(sheet); return "Đã gỡ, dữ liệu đã nhập vẫn giữ"; })}>Gỡ</Button>
          <span className="w-full text-muted-foreground">{sheet.lastSyncAt ? `Đồng bộ thành công lần cuối: ${dateTime(sheet.lastSyncAt)}` : "Chưa đồng bộ thành công lần nào"}{sheet.stale && " (dữ liệu đã cũ)"}</span>
          {sheet.error && <span className="w-full text-destructive">Lỗi gần nhất: {sheet.error}</span>}
          <ReportNotes report={sheet} kind={sheet.kind} />
        </div>
      ))}
      {!!sheets.data?.standaloneSheets?.length && <h3 className="mt-4 text-sm font-semibold">Sheet đang theo dõi ngoài danh sách link (Sheet riêng tư, Sheet đã gỡ)</h3>}
      {(sheets.data?.standaloneSheets ?? []).map(({ key = "", lastSyncAt, error }) => (
        <div key={key} className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="min-w-0 flex-1 truncate" title={key}>{key}</span>
          <Button size="sm" disabled={busy} onClick={() => confirm("Bỏ theo dõi Sheet này? Dữ liệu vẫn giữ, bot sẽ coi giá và tồn là do app quản lý.") && run(async () => { await api.sheets.forget(key); return "Đã bỏ theo dõi"; })}>Bỏ theo dõi</Button>
          <span className="w-full text-muted-foreground">{lastSyncAt ? `Đồng bộ thành công lần cuối: ${dateTime(lastSyncAt)}` : "Chưa đồng bộ thành công lần nào"}</span>
          {error && <span className="w-full text-destructive">Lỗi gần nhất: {error}</span>}
        </div>
      ))}
    </Card>
  );
}
