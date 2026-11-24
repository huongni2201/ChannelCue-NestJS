import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import type { HocMuc } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { bao } from "@/components/ui/toast";
import { Trang } from "@/components/trang";

type Hoc = { cho: HocMuc[]; thieu: HocMuc[]; duyet: HocMuc[] };

function Muc({ h, daDuyet, xong }: { h: HocMuc; daDuyet: boolean; xong: () => void }) {
  const [hoi, setHoi] = useState(h.hoi), [tra, setTra] = useState(h.tra);
  const lam = (trang: "duyet" | "xoa") => async () => {
    try { await goi("/api/hoc/sua", { id: h.id, hoi, tra, trang }); bao(trang === "xoa" ? "Đã bỏ" : "Đã lưu — bot dùng ngay"); xong(); } catch (e) { bao((e as Error).message); }
  };
  return (
    <Card className="mt-2">
      <Input value={hoi} onChange={(e) => setHoi(e.target.value)} aria-label="Câu hỏi" />
      <Textarea className="mt-2" value={tra} onChange={(e) => setTra(e.target.value)} placeholder="Câu trả lời đúng…" aria-label="Câu trả lời" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="default" onClick={lam("duyet")}>{daDuyet ? "Lưu sửa" : "Duyệt cho bot học"}</Button>
        <Button onClick={lam("xoa")}>{daDuyet ? "Xoá khỏi bộ nhớ bot" : "Bỏ qua"}</Button>
      </div>
    </Card>
  );
}

export function BotHoc() {
  const { taiTrangThai } = useApp();
  const [j, setJ] = useState<Hoc | null>(null);
  const tai = useCallback(() => { goi<Hoc>("/api/hoc").then(setJ).catch(() => {}); }, []);
  useEffect(tai, [tai]);
  const lamMoi = () => { tai(); taiTrangThai(); };
  const nhom: [string, string, HocMuc[] | undefined, boolean][] = [["Chờ duyệt", "Cho", j?.cho, false], ["Tài liệu chưa có", "Thieu", j?.thieu, false], ["Đã học", "Duyet", j?.duyet, true]];

  return (
    <Trang tieuDe="Bot tự học" mota={<>Mỗi khi bạn trả lời tay một câu khách hỏi, cặp hỏi–đáp nằm ở đây chờ duyệt. Câu khách hỏi mà tài liệu chưa có cũng được ghi lại — điền câu trả lời rồi duyệt, lần sau bot tự trả lời đúng. Mọi câu đã duyệt gom vào tài liệu <code>hoi-dap-da-hoc.txt</code>.</>}>
      {nhom.map(([ten, k, ds, daDuyet]) => (
        <div key={k}>
          <h2 className="mt-[18px] flex items-center gap-2 text-base font-semibold">{ten} <span className="text-[13px] font-normal text-muted-foreground">{ds ? `(${ds.length})` : ""}</span></h2>
          {ds && !ds.length && <p className="text-[13px] text-muted-foreground">Chưa có.</p>}
          {ds?.map((h) => <Muc key={h.id + h.hoi + h.tra} h={h} daDuyet={daDuyet} xong={lamMoi} />)}
        </div>
      ))}
    </Trang>
  );
}
