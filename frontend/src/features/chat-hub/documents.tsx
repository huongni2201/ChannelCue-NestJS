import { useRef, useState } from "react";
import { api, type SavedDocument } from "./api";
import { useApp } from "./context";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { PageShell } from "./page-shell";
import { SheetCard } from "./sheet-card";

// Text files travel as JSON, capped at 5 MB by the server.
const MAX_TEXT_FILE = 4e6;

/** Upload strategy per file type; the first matching entry wins. */
const FILE_HANDLERS: { test: RegExp; handle: (file: File) => Promise<SavedDocument> }[] = [
  { test: /\.pdf$/i, handle: (file) => api.documents.uploadPdf(file) },
  { test: /\.(docx|xlsx)$/i, handle: (file) => api.documents.uploadOffice(file) },
  { test: /\.(doc|xls)$/i, handle: async (file) => { throw new Error(file.name + ": tệp đời cũ — mở bằng Word/Excel rồi Lưu thành .docx/.xlsx"); } },
];

async function uploadFile(file: File) {
  const handler = FILE_HANDLERS.find(({ test }) => test.test(file.name));
  if (handler) return handler.handle(file);
  return api.documents.addText({ name: file.name, text: await file.text() });
}

export function DocumentsPage() {
  const { status, reloadStatus } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(""), [name, setName] = useState(""), [url, setUrl] = useState("");
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const files = [...(fileInput.current?.files ?? [])];
    if (!files.length && !text.trim() && !url.trim()) return toast("Chọn tệp, dán chữ hoặc nhập địa chỉ trang web trước.");
    if (text.trim() && url.trim()) return toast("Chỉ điền một trong hai: chữ dán hoặc địa chỉ trang web.");
    const tooBig = files.find((file) => !/\.(pdf|docx|xlsx)$/i.test(file.name) && file.size > MAX_TEXT_FILE);
    if (tooBig) return toast(tooBig.name + ": tệp chữ tối đa 4 MB.");
    setBusy(true);
    try {
      const saved: SavedDocument[] = [];
      for (const file of files) {
        setProgress("Đang đọc " + file.name + "…");
        saved.push(await uploadFile(file));
      }
      if (text.trim() || url.trim()) {
        setProgress("Đang thêm…");
        saved.push(await api.documents.addText({ name: name || undefined, text, url: url.trim() || undefined }));
      }
      if (fileInput.current) fileInput.current.value = "";
      setText(""); setUrl(""); setName(""); setProgress("");
      const replaced = saved.filter((doc) => doc.replaced).map((doc) => doc.name);
      // Trước đây tệp PDF/Word/Excel được lưu thành .txt: bản đó còn lại thì bot đọc cả giá cũ.
      const old = saved.map((doc) => doc.name.replace(/\.(pdf|docx|xlsx)$/i, ".txt")).filter((n, i) => n !== saved[i].name && status.documents.some((d) => d.name === n));
      toast((replaced.length ? "Đã thêm tài liệu. Đã thay bản cũ: " + replaced.join(", ") : "Đã thêm tài liệu")
        + (old.length ? ". Còn bản cũ " + old.join(", ") + " — nếu cùng tài liệu thì xoá để bot không đọc nội dung cũ" : "")); reloadStatus();
    } catch (e) { setProgress(""); toast((e as Error).message); }
    finally { setBusy(false); }
  };
  const remove = async (docName: string) => {
    if (!confirm("Xoá tài liệu " + docName + "?")) return;
    try { await api.documents.remove(docName); reloadStatus(); toast("Đã xoá " + docName); }
    catch (e) { toast((e as Error).message); }
  };

  return (
    <PageShell title="Tài liệu" description="Bảng giá, chính sách, FAQ, catalogue… Bot chỉ đưa cho AI tối đa 3 đoạn khớp nhất với câu hỏi, nên tài liệu dài bao nhiêu cũng không làm tăng tiền mỗi tin.">
      <Card className="mt-4">
        <Field label="Chọn tệp PDF, Word, Excel (tới 60 MB) hoặc .txt, .md, .csv (tới 4 MB)"><Input ref={fileInput} type="file" accept=".pdf,.docx,.xlsx,.txt,.md,.csv" multiple /></Field>
        <Field label="…hoặc dán chữ"><Textarea placeholder="Dán bảng giá, chính sách…" value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="Tên (khi dán chữ)"><Input placeholder="bang-gia" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="…hoặc đọc từ trang web"><Input placeholder="https://shop-cua-ban.vn/chinh-sach" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
        <div className="mt-3 flex flex-wrap items-center gap-2"><Button variant="default" disabled={busy} onClick={add}>Thêm tài liệu</Button><span role="status" className="text-[13px] text-muted-foreground">{progress}</span></div>
      </Card>
      <SheetCard />
      <Card className="mt-3.5">
        <Table>
          <thead><tr><Th>Tài liệu</Th><Th className="tabular-nums">Đoạn</Th><Th className="tabular-nums">Ký tự</Th><Th /></tr></thead>
          <tbody>
            {status.documents.map((doc) => (
              <tr key={doc.name}><Td>{doc.name}</Td><Td className="tabular-nums">{doc.chunks}</Td><Td className="tabular-nums">{doc.chars.toLocaleString("vi-VN")}</Td>
                <Td className="text-right"><Button size="sm" onClick={() => remove(doc.name)}>Xoá</Button></Td></tr>
            ))}
            {!status.documents.length && <tr><Td colSpan={4} className="text-[13px] text-muted-foreground">Chưa có tài liệu. Bot vẫn trả lời theo vai trò, nhưng chưa biết giá và chính sách riêng của bạn.</Td></tr>}
          </tbody>
        </Table>
      </Card>
    </PageShell>
  );
}
