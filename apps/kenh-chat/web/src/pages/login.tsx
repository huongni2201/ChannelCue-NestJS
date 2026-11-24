import { useState } from "react";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const submit = async () => {
    try { await api.auth.login(password); onSuccess(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <Card className="w-full max-w-sm">
        <h1 className="mb-1 text-[21px] font-bold tracking-tight">ChannelCue · Kênh Chat</h1>
        <p className="mb-3 text-[13px] text-muted-foreground">Chủ shop: mật khẩu in ra khi cài đặt. Nhân viên: mật khẩu chủ shop cấp riêng cho bạn.</p>
        <Input type="password" autoComplete="current-password" placeholder="Mật khẩu" aria-label="Mật khẩu" value={password}
          onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        <div className="mt-3"><Button variant="default" onClick={submit}>Đăng nhập</Button></div>
        <p role="alert" className="mt-3 text-[13px] text-destructive">{error}</p>
      </Card>
    </div>
  );
}
