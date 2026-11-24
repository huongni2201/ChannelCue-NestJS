import { useRef, useState } from "react";
import { useApp } from "@/app-context";
import { goi, guiTep } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { bao } from "@/components/ui/toast";
import { Trang } from "@/components/trang";

export function TaiLieu() {
  const { tt, taiTrangThai } = useApp();
  const tep = useRef<HTMLInputElement>(null);
  const [chu, setChu] = useState(""), [ten, setTen] = useState(""), [url, setUrl] = useState("");
  const [tien, setTien] = useState("");

  const them = async () => {
    try {
      for (const f of [...(tep.current?.files ?? [])]) {
        setTien("Đang đọc " + f.name + "…");
        if (/\.pdf$/i.test(f.name)) await guiTep("/api/tai-lieu/pdf", f.name, f);
        else if (/\.(docx|xlsx)$/i.test(f.name)) await guiTep("/api/tai-lieu/office", f.name, f);
        else if (/\.(doc|xls)$/i.test(f.name)) throw new Error(f.name + ": tệp đời cũ — mở bằng Word/Excel rồi Lưu thành .docx/.xlsx");
        else await goi("/api/tai-lieu", { ten: f.name, chu: await f.text() });
      }
      if (chu.trim() || url.trim()) {
        setTien("Đang thêm…");
        await goi("/api/tai-lieu", { ten: ten || undefined, chu, url: url.trim() || undefined });
      }
      if (tep.current) tep.current.value = "";
      setChu(""); setUrl(""); setTen(""); setTien("");
      bao("Đã thêm tài liệu"); taiTrangThai();
    } catch (e) { setTien(""); bao((e as Error).message); }
  };
  const xoa = async (t: string) => {
    if (!confirm("Xoá tài liệu " + t + "?")) return;
    await goi("/api/tai-lieu/xoa", { ten: t }); taiTrangThai(); bao("Đã xoá " + t);
  };

  return (
    <Trang tieuDe="Tài liệu" mota="Bảng giá, chính sách, FAQ, catalogue… Bot chỉ đưa cho AI tối đa 3 đoạn khớp nhất với câu hỏi, nên tài liệu dài bao nhiêu cũng không làm tăng tiền mỗi tin.">
      <Card className="mt-4">
        <Field label="Chọn tệp PDF, .txt, .md, .csv (tới 60 MB)"><Input ref={tep} type="file" accept=".pdf,.docx,.xlsx,.txt,.md,.csv" multiple /></Field>
        <Field label="…hoặc dán chữ"><Textarea placeholder="Dán bảng giá, chính sách…" value={chu} onChange={(e) => setChu(e.target.value)} /></Field>
        <Field label="Tên (khi dán chữ)"><Input placeholder="bang-gia" value={ten} onChange={(e) => setTen(e.target.value)} /></Field>
        <Field label="…hoặc đọc từ trang web"><Input placeholder="https://shop-cua-ban.vn/chinh-sach" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
        <div className="mt-3 flex flex-wrap items-center gap-2"><Button variant="default" onClick={them}>Thêm tài liệu</Button><span role="status" className="text-[13px] text-muted-foreground">{tien}</span></div>
      </Card>
      <Card className="mt-3.5">
        <Table>
          <thead><tr><Th>Tài liệu</Th><Th className="tabular-nums">Đoạn</Th><Th className="tabular-nums">Ký tự</Th><Th /></tr></thead>
          <tbody>
            {tt.taiLieu.map((t) => (
              <tr key={t.ten}><Td>{t.ten}</Td><Td className="tabular-nums">{t.doan}</Td><Td className="tabular-nums">{t.kyTu.toLocaleString("vi-VN")}</Td>
                <Td className="text-right"><Button size="sm" onClick={() => xoa(t.ten)}>Xoá</Button></Td></tr>
            ))}
            {!tt.taiLieu.length && <tr><Td colSpan={4} className="text-[13px] text-muted-foreground">Chưa có tài liệu. Bot vẫn trả lời theo vai trò, nhưng chưa biết giá và chính sách riêng của bạn.</Td></tr>}
          </tbody>
        </Table>
      </Card>
    </Trang>
  );
}
