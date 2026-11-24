import { useEffect, useState } from "react";
import { useApp } from "@/app-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { AiSettingsCards } from "./ai-settings";

interface Revid { hasKey?: boolean; keySource?: string; balance?: number | null }
const NUMBER_FIELDS = [
  ["runDelayMs", "Delay giữa các lần chạy (ms)", 1500, { min: 0, step: 100 }], ["requestTimeoutMs", "Timeout request (ms)", 30000, { min: 1000, step: 1000 }],
  ["maxLogs", "Số log giữ lại", 500, { min: 50, step: 50 }], ["accountHourlyCap", "Mỗi tài khoản tối đa / giờ", 6, { min: 1, max: 30 }], ["accountDailyCap", "Mỗi tài khoản tối đa / 24 giờ", 25, { min: 1, max: 100 }],
] as const;

export function SettingsTab() {
  const { state, reload } = useApp();
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<string | { error: string } | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const loadStatus = () => api<Revid>("GET", "/api/revidapi").then((r) => setStatus(r.hasKey ? `Đang dùng key từ ${r.keySource} · số dư ${r.balance ?? "?"} credit${r.balance == null ? " — key sai hoặc không kết nối được" : ""}` : "Chưa có key — AI trong app sẽ không chạy.")).catch((e: Error) => setStatus({ error: e.message }));
  useEffect(() => { void loadStatus(); }, []);
  const settings = state?.settings;
  useEffect(() => { if (settings) setValues(Object.fromEntries(NUMBER_FIELDS.map(([k, , def]) => [k, String(settings[k] ?? def)]))); }, [settings?.runDelayMs, settings?.requestTimeoutMs, settings?.maxLogs, settings?.accountHourlyCap, settings?.accountDailyCap]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (body: object, ok: string) => { try { await api("PATCH", "/api/settings", body); toast(ok); await reload(); await loadStatus(); return true; } catch (e) { toast((e as Error).message); return false; } };
  return (
    <div className="grid gap-3.5">
      <Card>
        <h3 className="mb-2 text-[13.5px] font-semibold">RevidAPI key</h3>
        <p className="text-muted-foreground">Một key dùng cho mọi chỗ AI trong app: viết content, chatbot, gợi ý trả lời, tự bình luận group, ảnh/video, remarketing. Lấy key ở revidapi.com/dashboard.</p>
        <div className="flex flex-wrap gap-2">
          <Input type="password" autoComplete="off" className="min-w-0 flex-1" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk_..." />
          <Button variant="default" onClick={async () => { const v = key.trim(); if (!v) return toast("Dán key vào ô trước"); if (await patch({ revidapiKey: v }, "Đã lưu key")) setKey(""); }}>Lưu key</Button>
          <Button variant="ghost" onClick={() => patch({ revidapiKey: "" }, "Đã xoá key nhập tay")}>Xoá key đã nhập</Button>
        </div>
        <div className="mt-3 text-muted-foreground">{status === null ? "Đang kiểm tra…" : typeof status === "string" ? status : status.error}</div>
      </Card>
      <AiSettingsCards />
      <div className="grid gap-3.5 md:grid-cols-2">
        <Card>
          <h3 className="mb-1 text-[13.5px] font-semibold">Hiệu năng</h3>
          {NUMBER_FIELDS.map(([k, label, , attrs]) => <Field key={k} label={label}><Input type="number" {...attrs} value={values[k] ?? ""} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></Field>)}
          <Button className="mt-3" variant="default" onClick={() => patch(Object.fromEntries(NUMBER_FIELDS.map(([k]) => [k, Number(values[k])])), "Đã lưu cài đặt")}>Lưu cài đặt</Button>
        </Card>
        <Card className="grid content-start gap-2">
          <h3 className="m-0 text-[13.5px] font-semibold">Kết nối & bảo mật</h3>
          <p className="m-0">Server chỉ lắng nghe trên <code>127.0.0.1</code> và dữ liệu nằm ở <code>data/db.json</code> (quyền 600).</p>
          <p className="m-0">Extension đồng bộ cookie qua <code>POST /api/extension/sync</code>. CORS chỉ mở cho <code>chrome-extension://</code> và localhost.</p>
          <div className="mt-1 flex gap-2"><a className={buttonVariants()} href="/api/state" target="_blank" rel="noreferrer">Xem state JSON</a><a className={buttonVariants()} href="/api/ops" target="_blank" rel="noreferrer">Xem ops JSON</a></div>
        </Card>
      </div>
    </div>
  );
}
