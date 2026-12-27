import { useEffect, useRef, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { addChannelOpen } from "@/dashboard/add-channel";
import { accountDialog, browserLogin } from "@/dashboard/accounts";

const PLATFORMS: [string, string][] = [["facebook", "Facebook"], ["tiktok", "TikTok"], ["zalo", "Zalo"], ["chatgpt", "ChatGPT (AI)"], ["gemini", "Gemini (AI)"], ["muse", "Muse (AI)"]];
const AI_PLATFORMS = ["chatgpt", "gemini", "muse"];

export function AddChannelHost() {
  const open = addChannelOpen.use();
  const close = () => addChannelOpen.set(false);
  return <Dialog open={open} onClose={close} className="w-[min(94vw,760px)]"><AddChannel onClose={close} /></Dialog>;
}

function AddChannel({ onClose }: { onClose: () => void }) {
  const { reload } = useApp();
  const [platform, setPlatform] = useState("facebook");
  const [label, setLabel] = useState("");
  const [proxy, setProxy] = useState("");
  const [direct, setDirect] = useState<{ phase: "idle" | "opening" | "waiting" | "done" | "failed"; message: string }>({ phase: "idle", message: "" });
  const attempt = useRef<AbortController | null>(null);
  const saved = useRef<{ platform: string; accountId: string } | null>(null); // thử lại thì dùng kênh đã lưu, không tạo trùng
  useEffect(() => () => attempt.current?.abort(), []);
  const begin = () => {
    if (attempt.current) return null;
    const controller = new AbortController();
    attempt.current = controller;
    return controller;
  };
  const finish = (controller: AbortController) => {
    if (attempt.current === controller) attempt.current = null;
  };
  const busy = direct.phase === "opening" || direct.phase === "waiting";

  const startDirect = async () => {
    const controller = begin();
    if (!controller) return;
    setDirect({ phase: "opening", message: "" });
    try {
      const accountId = saved.current?.platform === platform ? saved.current.accountId : undefined;
      const result = await browserLogin({ platform, label, proxy, accountId }, (message, accountId) => {
        saved.current = { platform, accountId };
        void reload();
        toast(message);
        setDirect({ phase: "waiting", message: "Đang chờ đăng nhập…" });
      }, controller.signal, message => setDirect({ phase: "waiting", message }));
      if (controller.signal.aborted) return;
      setDirect({ phase: result.ok ? "done" : "failed", message: result.message });
      await reload();
      if (result.ok) {
        saved.current = null;
        if (!controller.signal.aborted) onClose();
      }
    } catch (error) {
      if (!controller.signal.aborted) setDirect({ phase: "failed", message: (error as Error).message });
    } finally { finish(controller); }
  };

  const method = "grid content-start gap-2 rounded-xl border p-3.5";
  const isAi = AI_PLATFORMS.includes(platform);
  return (
    <div>
      <div className="mb-3 flex items-center"><h2 className="m-0 text-base font-semibold">Thêm kênh</h2><Button size="sm" variant="ghost" className="ml-auto" aria-label="Đóng" onClick={onClose}>✕</Button></div>
      <div className="mb-3 flex flex-wrap gap-2">
        {PLATFORMS.map(([p, name]) => (
          <label key={p} className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
            <input type="radio" name="platform" className="accent-primary" checked={platform === p} disabled={busy} onChange={() => setPlatform(p)} />{name}
          </label>
        ))}
      </div>
      {isAi && <Alert>Tài khoản AI web chỉ dùng để tạo video. Cần tự đăng nhập, mật khẩu không được lưu. Điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản có thể bị khoá.{platform === "gemini" && " Gemini dùng đăng nhập Google: dán cookie .google.com là trao cả tài khoản Google — nên dùng “Đăng nhập trực tiếp” (profile riêng)."}</Alert>}
      <div className="grid gap-3">
        <section className={method}>
          <h3 className="m-0 text-[13px] font-semibold">Đăng nhập trực tiếp</h3>
          <p className="m-0 text-muted-foreground">Mở một cửa sổ trình duyệt riêng cho kênh này (hồ sơ riêng, proxy riêng). Bạn tự đăng nhập; khi xong, cookie được lưu lại. Mật khẩu không được lưu.</p>
          <label className="text-[13px] text-muted-foreground">Tên gợi nhớ<Input className="mt-1 text-foreground" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="vd: Acc bán hàng 2" /></label>
          <label className="text-[13px] text-muted-foreground">Proxy (không bắt buộc)<Input className="mt-1 text-foreground" value={proxy} onChange={(e) => setProxy(e.target.value)} placeholder="http://user:pass@host:port" /></label>
          <div><Button size="sm" disabled={busy} onClick={startDirect}>{direct.phase === "opening" ? "Đang mở cửa sổ…" : "Mở cửa sổ đăng nhập"}</Button></div>
          {direct.message && <div className={direct.phase === "done" ? "text-success" : direct.phase === "failed" ? "text-warning" : "text-muted-foreground"}>{direct.message}</div>}
        </section>
      </div>
      <p className="mb-0 mt-3 text-muted-foreground">Đã có cookie sẵn? <button className="text-primary underline" onClick={() => { onClose(); accountDialog.set({ kind: "add" }); }}>Dán cookie thủ công</button></p>
    </div>
  );
}
