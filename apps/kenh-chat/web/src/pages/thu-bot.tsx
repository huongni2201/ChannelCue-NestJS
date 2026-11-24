import { useState } from "react";
import { goi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Trang } from "@/components/trang";

export function ThuBot() {
  const [cau, setCau] = useState("");
  const [kq, setKq] = useState("");
  const thu = async () => {
    setKq("Đang trả lời…");
    try {
      const r = await goi<{ ra: string; doan: string[] }>("/api/thu", { chu: cau });
      setKq((r.ra || "(bot không trả lời — kiểm tra: bot đang bật, API key, giờ hoạt động)") + (r.doan.length ? "\n\nDựa trên tài liệu: " + r.doan.join(", ") : "\n\n(không dùng tài liệu nào)"));
    } catch (e) { setKq((e as Error).message); }
  };
  return (
    <Trang tieuDe="Thử bot" mota="Gõ như khách hàng để xem bot trả lời thế nào trước khi bật cho khách thật. Lượt thử vẫn tính token.">
      <Card className="mt-4">
        <Input placeholder="shop có giao hàng tỉnh không?" aria-label="Câu hỏi thử" value={cau} onChange={(e) => setCau(e.target.value)} onKeyDown={(e) => e.key === "Enter" && thu()} />
        <div className="mt-3"><Button variant="default" onClick={thu}>Gửi thử</Button></div>
        <p role="status" className="mt-3 whitespace-pre-wrap">{kq}</p>
      </Card>
    </Trang>
  );
}
