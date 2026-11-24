import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import type { ThongKe } from "@/lib/types";
import { phut } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { bao } from "@/components/ui/toast";
import { Trang } from "@/components/trang";

export function NhanVien() {
  const { tt, nv, the, taiTrangThai } = useApp();
  const [ten, setTen] = useState("");
  const [mk, setMk] = useState<{ ten: string; mk: string } | null>(null);
  const [ngay, setNgay] = useState("7");
  const [tk, setTk] = useState<ThongKe | null>(null);
  const tenNv = (id: string) => nv.find((x) => x.id === id)?.ten || "nhân viên đã xoá";

  const taiTk = useCallback(() => { goi<ThongKe>("/api/thong-ke?ngay=" + ngay).then(setTk).catch(() => {}); }, [ngay]);
  useEffect(taiTk, [taiTk]);

  const viec = async (than: object, xong?: (j: any) => void) => {
    try { const j = await goi("/api/nhan-vien", than); await taiTrangThai(false); xong?.(j); } catch (e) { bao((e as Error).message); }
  };
  const hienMk = (t: string, m: string) => setMk({ ten: t, mk: m });
  const dc = tt.diaChiNhanVien || [];
  const c = tt.cauHinh;

  return (
    <Trang tieuDe="Nhân viên" mota="Mỗi nhân viên có mật khẩu riêng, chỉ thấy Hộp thư: cuộc được giao cho mình và cuộc chưa giao ai. Không xem được khoá API, tài liệu hay cài đặt bot.">
      <Card className="mt-4">
        <Checkbox checked={!!c.chiaTuDong} onChange={(e) => viec({ viec: "chia", bat: e.target.checked }, () => bao(e.target.checked ? "Đã bật tự chia" : "Đã tắt tự chia"))}>Tự chia khách mới cho nhân viên đang ít việc nhất (24 giờ qua)</Checkbox>
        <p className="mt-1.5 text-[13px] text-muted-foreground">Tắt thì khách mới nằm ở "Chưa giao" — ai trả lời trước thì nhận cuộc đó.</p>
      </Card>
      <Card className="mt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="w-auto flex-1" placeholder="Tên nhân viên, vd. Lan" aria-label="Tên nhân viên" maxLength={40} value={ten} onChange={(e) => setTen(e.target.value)} />
          <Button variant="default" onClick={() => viec({ viec: "them", ten }, (j) => { setTen(""); hienMk(j.ten, j.matKhau); })}>Thêm</Button>
        </div>
        {mk && <Alert variant="loi">Mật khẩu của <b>{mk.ten}</b>: <code className="select-all">{mk.mk}</code> — chép gửi nhân viên ngay, trang này chỉ hiện một lần.</Alert>}
        <Table className="mt-2.5">
          <tbody>
            {nv.map((n) => (
              <tr key={n.id}>
                <Td>👤 {n.ten}</Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" onClick={() => viec({ viec: "doi-mk", id: n.id }, (j) => hienMk(n.ten, j.matKhau))}>Cấp mật khẩu mới</Button>{" "}
                  <Button size="sm" onClick={() => confirm(`Xoá ${tenNv(n.id)}? Cuộc của người này về "Chưa giao".`) && viec({ viec: "xoa", id: n.id }, () => bao("Đã xoá"))}>Xoá</Button>
                </Td>
              </tr>
            ))}
            {!nv.length && <tr><Td className="text-[13px] text-muted-foreground">Chưa có nhân viên. Một mình chủ shop vẫn dùng bình thường.</Td></tr>}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-3">
        <Checkbox checked={!!c.botImKhiGiao} onChange={(e) => viec({ viec: "bot-im", bat: e.target.checked }, () => bao("Đã lưu"))}>Bot im ở cuộc đã giao nhân viên (chỉ trả lời cuộc chưa giao)</Checkbox>
      </Card>
      <Card className="mt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><b>Thống kê</b>
          <Select className="w-auto" aria-label="Khoảng thời gian" value={ngay} onChange={(e) => setNgay(e.target.value)}>
            <option value="1">Hôm nay (24 giờ)</option><option value="7">7 ngày</option><option value="30">30 ngày</option>
          </Select>
        </div>
        {tk && (
          <div className="overflow-x-auto">
            <Table className="mt-2">
              <thead><tr><Th>Người trả lời</Th><Th className="tabular-nums">Tin gửi</Th><Th className="tabular-nums">Số khách</Th><Th className="tabular-nums">Trả lời TB</Th><Th className="tabular-nums">Xong/được giao</Th></tr></thead>
              <tbody>
                {[...tk.nguoi].sort((a, b) => b.tin - a.tin).map((n) => {
                  const x = nv.find((v) => v.ten === n.ten), g = x && tk.theoNv[x.id];
                  return <tr key={n.ten}><Td>👤 {n.ten}</Td><Td className="tabular-nums">{n.tin}</Td><Td className="tabular-nums">{n.cuoc}</Td><Td className="tabular-nums">{phut(n.traLoiTb)}</Td><Td className="tabular-nums">{g ? g.xong + "/" + g.cuoc : "—"}</Td></tr>;
                })}
                {!tk.nguoi.length && <tr><Td colSpan={5} className="text-[13px] text-muted-foreground">Chưa ai trả lời tay trong khoảng này.</Td></tr>}
              </tbody>
            </Table>
            <p className="mt-2 text-[13px] text-muted-foreground">Khách đang chờ người trả lời: <b>{tk.chuaTraLoi}</b> · Thẻ: {the.length
              ? the.map((t) => <span key={t.id} className="mr-1 inline-block rounded-full px-[7px] text-[11px] font-semibold leading-[17px] text-white" style={{ background: t.mau }}>{t.ten}: {tk.the[t.id] || 0}</span>)
              : "chưa có"}</p>
            <p className="mt-1 text-xs text-muted-foreground">"Trả lời TB" = từ tin khách đầu tiên chưa ai trả lời tay tới tin của người đó.</p>
          </div>
        )}
      </Card>
      <Card className="mt-3">
        <b>Nhân viên mở ở đâu?</b>
        <ul className="mt-1.5 list-disc pl-[18px] text-[13px] text-muted-foreground">
          {dc.length
            ? <>{dc.map((d) => <li key={d}><code>{d}</code></li>)}<li>Điện thoại/máy nhân viên phải cùng mạng Wi-Fi với máy chạy bot (trừ địa chỉ https).</li></>
            : <li>Bot đang chỉ mở trên máy này. Nhân viên dùng chung máy này, hoặc gắn tên miền riêng ở mục Kết nối.</li>}
        </ul>
      </Card>
    </Trang>
  );
}
