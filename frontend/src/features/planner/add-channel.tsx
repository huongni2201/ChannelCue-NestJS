import { useEffect, useRef, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { addChannelOpen } from "@/dashboard/add-channel";
import { api } from "@/dashboard/api";
import { accountDialog } from "@/dashboard/accounts";

const PLATFORMS: [string, string, string][] = [["facebook", "Facebook", "https://www.facebook.com/"], ["tiktok", "TikTok", "https://www.tiktok.com/login"], ["zalo", "Zalo", "https://chat.zalo.me/"], ["chatgpt", "ChatGPT (AI)", "https://chatgpt.com/"], ["gemini", "Gemini (AI)", "https://gemini.google.com/"], ["muse", "Muse (AI)", "https://muse.ai/"]];
const AI_PLATFORMS = ["chatgpt", "gemini", "muse"]; // đợt 1: chỉ đăng nhập trực tiếp / dán cookie, chưa đồng bộ qua extension
const EXT_WAIT_MS = 180_000, EXT_POLL_MS = 4000, DIRECT_WAIT_MS = 11 * 60_000, DIRECT_POLL_MS = 2000;

export function AddChannelHost() {
  const open = addChannelOpen.use();
  const close = () => addChannelOpen.set(false);
  return <Dialog open={open} onClose={close} className="w-[min(94vw,760px)]"><AddChannel onClose={close} /></Dialog>;
}

function AddChannel({ onClose }: { onClose: () => void }) {
  const { state, reload } = useApp();
  const [platform, setPlatform] = useState("facebook");
  const [label, setLabel] = useState("");
  const [proxy, setProxy] = useState("");
  const [extWait, setExtWait] = useState<"idle" | "waiting" | "timeout">("idle");
  const [direct, setDirect] = useState<{ phase: "idle" | "opening" | "waiting" | "done" | "failed"; message: string }>({ phase: "idle", message: "" });
  const timers = useRef<ReturnType<typeof setInterval>[]>([]);
  const known = useRef(new Set((state?.accounts ?? []).map((a) => a.id)));
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => () => timers.current.forEach(clearInterval), []);
  const track = (t: ReturnType<typeof setInterval>) => { timers.current.push(t); return t; };

  // Extension: the user logs in in their own Chrome; the extension posts the session, a new account appears.
  const startExtension = () => {
    window.open(PLATFORMS.find((p) => p[0] === platform)![2], "_blank", "noopener");
    setExtWait("waiting");
    const started = Date.now();
    const timer = track(setInterval(async () => {
      await reload();
      const fresh = latest.current?.accounts.find((a) => !known.current.has(a.id));
      if (fresh) { clearInterval(timer); toast(`Đã thêm kênh ${fresh.label}`); onClose(); }
      else if (Date.now() - started > EXT_WAIT_MS) { clearInterval(timer); setExtWait("timeout"); }
    }, EXT_POLL_MS));
  };

  // Direct: the server opens its own browser window for this channel; poll the session until it ends.
  const startDirect = async () => {
    setDirect({ phase: "opening", message: "" });
    try {
      const r = await api<{ id: string; message?: string }>("POST", "/api/login-sessions", { platform, label, proxy });
      toast(r.message || "Đã mở cửa sổ đăng nhập");
      setDirect({ phase: "waiting", message: "Đang chờ đăng nhập…" });
      const started = Date.now();
      const timer = track(setInterval(async () => {
        let s: { status: string; message?: string };
        try { s = await api("GET", `/api/login-sessions/${r.id}`); } catch { return; }
        if (s.status === "done") {
          clearInterval(timer); setDirect({ phase: "done", message: s.message || "Đăng nhập thành công" });
          await reload(); setTimeout(onClose, 900);
        } else if (["error", "timeout", "cancelled", "closed"].includes(s.status)) {
          clearInterval(timer); setDirect({ phase: "failed", message: s.message || "Đăng nhập thất bại" });
        } else if (Date.now() - started > DIRECT_WAIT_MS) {
          clearInterval(timer); setDirect({ phase: "failed", message: "Hết thời gian chờ." });
        } else setDirect({ phase: "waiting", message: s.message || "Đang chờ đăng nhập…" });
      }, DIRECT_POLL_MS));
    } catch (e) { toast((e as Error).message); setDirect({ phase: "idle", message: "" }); }
  };

  const method = "grid content-start gap-2 rounded-xl border p-3.5";
  const isAi = AI_PLATFORMS.includes(platform);
  return (
    <div>
      <div className="mb-3 flex items-center"><h2 className="m-0 text-base font-semibold">Thêm kênh</h2><Button size="sm" variant="ghost" className="ml-auto" aria-label="Đóng" onClick={onClose}>✕</Button></div>
      <div className="mb-3 flex flex-wrap gap-2">
        {PLATFORMS.map(([p, name]) => (
          <label key={p} className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
            <input type="radio" name="platform" className="accent-primary" checked={platform === p} onChange={() => setPlatform(p)} />{name}
          </label>
        ))}
      </div>
      {isAi && <Alert>Tài khoản AI dùng cho bước “viết lại bài đăng nhóm”. Cần tự đăng nhập, mật khẩu không được lưu. Điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản có thể bị khoá.{platform === "gemini" && " Gemini dùng đăng nhập Google: đồng bộ cookie .google.com là đồng bộ cả tài khoản Google — nên dùng “Đăng nhập trực tiếp” (profile riêng)."}</Alert>}
      <div className={isAi ? "grid gap-3" : "grid gap-3 md:grid-cols-2"}>
        {!isAi && <section className={method}>
          <h3 className="m-0 text-[13px] font-semibold">Dùng extension ChannelCue</h3>
          <p className="m-0 text-muted-foreground">Đăng nhập trong Chrome của bạn như bình thường. Extension thấy phiên đăng nhập và tự gửi về đây.</p>
          <ol className="m-0 ml-4 list-decimal text-muted-foreground"><li>Cài và bật extension ChannelCue</li><li>Mở trang đăng nhập bên dưới, đăng nhập tài khoản</li><li>Quay lại đây, kênh mới sẽ tự xuất hiện</li></ol>
          <div><Button variant="default" size="sm" onClick={startExtension}>Mở trang đăng nhập</Button></div>
          {extWait === "waiting" && <div className="text-muted-foreground">Đang chờ extension gửi phiên…</div>}
          {extWait === "timeout" && <div className="text-muted-foreground">Chưa nhận được phiên. Kiểm tra extension đã bật và đã đăng nhập xong.</div>}
        </section>}
        <section className={method}>
          <h3 className="m-0 text-[13px] font-semibold">Đăng nhập trực tiếp</h3>
          <p className="m-0 text-muted-foreground">Mở một cửa sổ trình duyệt riêng cho kênh này (hồ sơ riêng, proxy riêng). Bạn tự đăng nhập; khi xong, cookie được lưu lại. Mật khẩu không được lưu.</p>
          <label className="text-[13px] text-muted-foreground">Tên gợi nhớ<Input className="mt-1 text-foreground" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="vd: Acc bán hàng 2" /></label>
          <label className="text-[13px] text-muted-foreground">Proxy (không bắt buộc)<Input className="mt-1 text-foreground" value={proxy} onChange={(e) => setProxy(e.target.value)} placeholder="http://user:pass@host:port" /></label>
          <div><Button size="sm" disabled={direct.phase === "opening" || direct.phase === "waiting"} onClick={startDirect}>{direct.phase === "opening" ? "Đang mở cửa sổ…" : "Mở cửa sổ đăng nhập"}</Button></div>
          {direct.message && <div className={direct.phase === "done" ? "text-success" : direct.phase === "failed" ? "text-warning" : "text-muted-foreground"}>{direct.message}</div>}
        </section>
      </div>
      <p className="mb-0 mt-3 text-muted-foreground">Đã có cookie sẵn? <button className="text-primary underline" onClick={() => { onClose(); accountDialog.set({ kind: "add" }); }}>Dán cookie thủ công</button></p>
    </div>
  );
}
