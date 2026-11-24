import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import type { KhachDong } from "@/lib/types";
import { TEN_KENH, gioNgan } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { bao } from "@/components/ui/toast";
import { Trang } from "@/components/trang";

export function KhachHang() {
  const { the, moCuoc } = useApp();
  const [tim, setTim] = useState(""), [theLoc, setTheLoc] = useState(""), [sdt, setSdt] = useState(false);
  const [k, setK] = useState<{ tong: number; ds: KhachDong[] } | null>(null);
  const q = `tim=${encodeURIComponent(tim.trim())}&the=${encodeURIComponent(theLoc)}&sdt=${sdt ? 1 : ""}`;

  useEffect(() => {
    const h = setTimeout(() => { goi("/api/khach-hang?" + q).then(setK).catch((e) => bao(e.message)); }, 250);
    return () => clearTimeout(h);
  }, [q]);

  return (
    <Trang tieuDe="Khách hàng" mota={<>Mỗi người từng nhắn một dòng. Tên, SĐT, email, địa chỉ do bot tự ghi khi khách nhắn (sửa ở ô "Ghi nhớ về khách" trong cuộc chat). Lọc theo thẻ rồi <b>Xuất CSV</b> để remarketing: gửi Zalo ZNS/SMS theo SĐT, tạo tệp đối tượng quảng cáo Facebook/Google theo SĐT, email.</>}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input className="min-w-[180px] flex-1" placeholder="Tìm tên, SĐT, địa chỉ…" aria-label="Tìm khách" value={tim} onChange={(e) => setTim(e.target.value)} />
        <Select className="w-auto" aria-label="Lọc theo thẻ" value={theLoc} onChange={(e) => setTheLoc(e.target.value)}>
          <option value="">Mọi thẻ</option>{the.map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </Select>
        <Checkbox className="whitespace-nowrap text-[13px] text-muted-foreground" checked={sdt} onChange={(e) => setSdt(e.target.checked)}>Có SĐT</Checkbox>
        <Button variant="default" onClick={() => { location.href = "/api/khach-hang?csv=1&" + q; }}>⬇ Xuất CSV</Button>
      </div>
      {k && <p className="my-2 text-[13px] text-muted-foreground">{k.tong} khách{k.tong > k.ds.length ? ` · hiện ${k.ds.length} người gần nhất, Xuất CSV lấy đủ` : ""}</p>}
      <div className="overflow-x-auto">
        <Table>
          <thead><tr><Th>Tên</Th><Th>SĐT</Th><Th>Email</Th><Th>Địa chỉ</Th><Th>Thẻ</Th><Th>Kênh</Th><Th className="tabular-nums">Nhắn lần cuối</Th></tr></thead>
          <tbody>
            {k?.ds.map((x) => (
              <tr key={x.khoa} title={x.coChat ? "Mở cuộc chat" : undefined} className={x.coChat ? "cursor-pointer hover:bg-primary-soft" : ""} onClick={() => x.coChat && moCuoc(x.khoa)}>
                <Td className="align-top">{x.ten || "—"}</Td><Td className="whitespace-nowrap align-top">{x.nho["SĐT"] || ""}</Td><Td className="align-top">{x.nho["Email"] || ""}</Td>
                <Td className="align-top">{x.nho["Địa chỉ"] || ""}</Td>
                <Td className="align-top">{x.the.map((id) => the.find((t) => t.id === id)).filter((t) => !!t).map((t) =>
                  <span key={t!.id} className="mr-[3px] inline-block rounded-full px-[7px] text-[11px] font-semibold leading-[17px] text-white" style={{ background: t!.mau }}>{t!.ten}</span>)}</Td>
                <Td className="align-top">{TEN_KENH[x.kenh] || x.kenh}</Td><Td className="align-top tabular-nums">{gioNgan(x.luc)}</Td>
              </tr>
            ))}
            {k && !k.ds.length && <tr><Td colSpan={7} className="text-[13px] text-muted-foreground">Chưa có khách khớp bộ lọc.</Td></tr>}
          </tbody>
        </Table>
      </div>
    </Trang>
  );
}
