import { useEffect, useRef, useState } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Muted } from "./shared";

const POLL_MS = 2000;
const MAX_CONSECUTIVE_ERRORS = 20;
const REDIRECT_DELAY_MS = 5000;
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

interface Banner { text: string; ok: boolean }

// Custom domain: submit → poll every 2s until the server finished installing (the bot may restart meanwhile).
export function CustomDomainSetup() {
  const { status, reloadStatus } = useApp();
  const current = status.customDomain || {};
  const [enabled, setEnabled] = useState(!!current.name);
  const [domain, setDomain] = useState(current.name || "");
  const [banner, setBanner] = useState<Banner | null>(null);
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => { setEnabled(!!current.name); setDomain(current.name || ""); }, [current.name]);
  useEffect(() => () => clearInterval(pollTimer.current), []);

  const watchInstall = () => {
    clearInterval(pollTimer.current);
    setBusy(true); setBanner({ text: "Đang kiểm tra…", ok: true });
    let consecutiveErrors = 0;
    pollTimer.current = setInterval(async () => {
      let result;
      try { result = await api.customDomain.check(); consecutiveErrors = 0; }
      catch { if (++consecutiveErrors > MAX_CONSECUTIVE_ERRORS) { clearInterval(pollTimer.current); setBusy(false); } return; }
      setLog(result.log || "");
      if (result.running) return;
      clearInterval(pollTimer.current); setBusy(false);
      let text = result.message ?? "";
      await reloadStatus(true).catch(() => {});
      // After switching domain the bot only listens locally, so reopen the panel through https://<domain>.
      if (result.ok && result.domain && ![...LOCAL_HOSTS, result.domain].includes(location.hostname)) {
        text += `\nChuyển sang https://${result.domain} sau 5 giây (đăng nhập lại)…`;
        setTimeout(() => (location.href = `https://${result.domain}/`), REDIRECT_DELAY_MS);
      }
      setBanner({ text, ok: !!result.ok });
    }, POLL_MS);
  };
  useEffect(() => { if (current.running && !pollTimer.current) watchInstall(); }, [current.running]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (value: string) => { try { await api.customDomain.set(value); watchInstall(); } catch (e) { toast((e as Error).message); } };
  const toggle = (on: boolean) => {
    setEnabled(on);
    // Unticking while a custom domain is active means going back to the tunnel.
    if (!on && current.name) {
      if (confirm("Bỏ tên miền riêng, quay lại đường hầm Cloudflare? Webhook ở Zalo OA / Facebook sẽ phải dán lại.")) submit(""); else setEnabled(true);
    }
  };
  const hint = current.canAutoInstall
    ? "Tại nơi quản lý tên miền, thêm bản ghi A trỏ tên miền này về IP của VPS. Bot sẽ tự cài HTTPS (Caddy hoặc nginx + certbot) và mở cổng 80/443, mất khoảng 1–3 phút."
    : `Máy này không tự cài HTTPS được. Hãy tự trỏ tên miền về http://127.0.0.1:${current.port || 8790} (Cloudflare Tunnel có tên, hoặc nginx/Caddy có sẵn) rồi bấm kiểm tra.`;

  return (
    <details className="mt-2">
      <summary className="cursor-pointer">Dùng tên miền riêng (địa chỉ cố định, khuyên dùng)</summary>
      <Checkbox className="mt-2" checked={enabled} onChange={(e) => toggle(e.target.checked)}>Bật tên miền riêng</Checkbox>
      {enabled && (
        <div>
          <Field label="Tên miền con dành riêng cho bot"><Input placeholder="chat.tenmien.vn" autoComplete="off" spellCheck={false} value={domain} onChange={(e) => setDomain(e.target.value)} /></Field>
          <Muted>{hint}</Muted>
          <div className="mt-3"><Button variant="default" disabled={busy} onClick={() => domain.trim() ? submit(domain.trim()) : toast("Nhập tên miền")}>Kiểm tra &amp; dùng</Button></div>
        </div>
      )}
      {banner && <p role="status" className={banner.ok ? "whitespace-pre-wrap" : "my-2 whitespace-pre-wrap rounded-lg border border-destructive-border bg-destructive-soft px-2.5 py-2 text-[13px] text-destructive"}>{banner.text}</p>}
      {log && <details><summary className="text-[13px] text-muted-foreground">Nhật ký</summary><pre className="max-h-[260px] overflow-auto whitespace-pre-wrap text-xs">{log}</pre></details>}
    </details>
  );
}
