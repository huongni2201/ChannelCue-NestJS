import { useState } from "react";
import { goi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function DangNhap({ onXong }: { onXong: () => void }) {
  const [mk, setMk] = useState("");
  const [loi, setLoi] = useState("");
  const vao = async () => {
    try { await goi("/api/dang-nhap", { matKhau: mk }); onXong(); } catch (e) { setLoi((e as Error).message); }
  };
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <Card className="w-full max-w-sm">
        <h1 className="mb-1 text-[21px] font-bold tracking-tight">ChannelCue · Kênh Chat</h1>
        <p className="mb-3 text-[13px] text-muted-foreground">Chủ shop: mật khẩu in ra khi cài đặt. Nhân viên: mật khẩu chủ shop cấp riêng cho bạn.</p>
        <Input type="password" autoComplete="current-password" placeholder="Mật khẩu" aria-label="Mật khẩu" value={mk}
          onChange={(e) => setMk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && vao()} />
        <div className="mt-3"><Button variant="default" onClick={vao}>Đăng nhập</Button></div>
        <p role="alert" className="mt-3 text-[13px] text-destructive">{loi}</p>
      </Card>
    </div>
  );
}
