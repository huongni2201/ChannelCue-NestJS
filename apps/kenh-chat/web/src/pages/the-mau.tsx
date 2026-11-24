import { useRef, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import type { CauMau, TheKhach } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Table, Td } from "@/components/ui/table";
import { bao } from "@/components/ui/toast";
import { Trang } from "@/components/trang";

type Khoa<T> = T & { k: number };

export function TheMau() {
  const { the, mau, taiTrangThai } = useApp();
  const dem = useRef(0);
  const gan = <T,>(a: T[]): Khoa<T>[] => a.map((x) => ({ ...x, k: dem.current++ }));
  const [t, setT] = useState(() => gan<Partial<TheKhach>>(the));
  const [m, setM] = useState(() => gan<Partial<CauMau>>(mau));
  const sua = <T,>(set: React.Dispatch<React.SetStateAction<Khoa<T>[]>>, k: number, p: Partial<T>) => set((a) => a.map((x) => (x.k === k ? { ...x, ...p } : x)));

  const luu = async () => {
    try {
      await goi("/api/the-mau", { the: t.map(({ id, mau, ten, tu }) => ({ id: id || "", mau, ten, tu })), mau: m.map(({ tat, chu }) => ({ tat, chu })) });
      const moi = await taiTrangThai(false);
      setT(gan(moi.the || moi.cauHinh.the || [])); setM(gan(moi.mau || moi.cauHinh.mau || []));
      bao("Đã lưu thẻ và câu mẫu");
    } catch (e) { bao((e as Error).message); }
  };

  return (
    <Trang tieuDe="Thẻ & câu mẫu" mota={<>Thẻ để phân loại khách (một khách gắn nhiều thẻ, lọc theo thẻ ở Hộp thư). Ô từ khoá: khách nhắn có cụm đó (không cần dấu, cách nhau dấu phẩy) thì thẻ tự gắn. Câu mẫu: trong ô trả lời gõ <code>/</code> + tên tắt để chèn nhanh. Nhân viên dùng chung.</>}>
      <Card className="mt-4">
        <b>Thẻ khách</b>
        <Table className="mt-2"><tbody>
          {t.map((x) => (
            <tr key={x.k}>
              <Td className="w-[46px]"><Input type="color" className="h-8 w-[38px] p-0.5" aria-label="Màu thẻ" value={x.mau || "#1c7ed6"} onChange={(e) => sua(setT, x.k, { mau: e.target.value })} /></Td>
              <Td><Input placeholder="Tên thẻ, vd. Khách VIP" maxLength={30} aria-label="Tên thẻ" value={x.ten || ""} onChange={(e) => sua(setT, x.k, { ten: e.target.value })} /></Td>
              <Td><Input placeholder="Tự gắn khi khách nhắn: giá sỉ, đại lý" maxLength={300} aria-label="Từ khoá tự gắn thẻ" value={x.tu || ""} onChange={(e) => sua(setT, x.k, { tu: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => setT((a) => a.filter((y) => y.k !== x.k))}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table>
        <div className="mt-3"><Button size="sm" onClick={() => setT((a) => [...a, { k: dem.current++, id: "", mau: "#1c7ed6" }])}>+ Thêm thẻ</Button></div>
      </Card>
      <Card className="mt-3">
        <b>Câu trả lời mẫu</b>
        <Table className="mt-2"><tbody>
          {m.map((x) => (
            <tr key={x.k}>
              <Td className="w-[120px]"><Input placeholder="tên tắt" maxLength={20} aria-label="Tên tắt" value={x.tat || ""} onChange={(e) => sua(setM, x.k, { tat: e.target.value })} /></Td>
              <Td><Textarea className="min-h-11" aria-label="Nội dung câu mẫu" placeholder="Nội dung chèn vào ô trả lời" value={x.chu || ""} onChange={(e) => sua(setM, x.k, { chu: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => setM((a) => a.filter((y) => y.k !== x.k))}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table>
        <div className="mt-3"><Button size="sm" onClick={() => setM((a) => [...a, { k: dem.current++ }])}>+ Thêm câu mẫu</Button></div>
      </Card>
      <div className="mt-3"><Button variant="default" onClick={luu}>Lưu</Button></div>
    </Trang>
  );
}
