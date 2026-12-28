import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { AiSettingsCards } from "./ai-settings";

const NUMBER_FIELDS = [
  ["runDelayMs", "Độ trễ (ms)", 1500, { min: 0, step: 100 }], ["requestTimeoutMs", "Chờ phản hồi (ms)", 30000, { min: 1000, step: 1000 }],
  ["maxLogs", "Số log giữ lại", 500, { min: 50, step: 50 }], ["accountHourlyCap", "Mỗi tài khoản / giờ", 6, { min: 1, max: 30 }], ["accountDailyCap", "Mỗi tài khoản / 24 giờ", 25, { min: 1, max: 100 }],
  ["maxConcurrentBrowsers", "Tài khoản song song", 4, { min: 1, max: 10 }], ["aiParallel", "Lượt agy song song", 4, { min: 1, max: 12 }],
] as const;

export function SettingsTab() {
  const { state, reload } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  const [logLevel, setLogLevel] = useState("info");
  const settings = state?.settings;
  useEffect(() => {
    if (settings) {
      setValues(Object.fromEntries(NUMBER_FIELDS.map(([k, , def]) => [k, String(settings[k] ?? def)])));
      setLogLevel(String(settings.logLevel || "info"));
    }
  }, [settings?.runDelayMs, settings?.requestTimeoutMs, settings?.maxLogs, settings?.accountHourlyCap, settings?.accountDailyCap, settings?.maxConcurrentBrowsers, settings?.aiParallel, settings?.logLevel]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (body: object, ok: string) => { try { await api("PATCH", "/api/settings", body); toast(ok); await reload(); return true; } catch (e) { toast((e as Error).message); return false; } };
  return (
    <div className="grid gap-3.5">
      <AiSettingsCards />
      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <Card className="py-3 md:py-3">
          <h3 className="mb-2 text-sm font-semibold">Hiệu năng</h3>
          <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4">
            {NUMBER_FIELDS.map(([k, label, , attrs]) => <Field className="mt-0 min-w-0" key={k} label={label}><Input type="number" {...attrs} value={values[k] ?? ""} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></Field>)}
            <Field className="mt-0 min-w-0" label="Mức log">
              <Select value={logLevel} onChange={(e) => setLogLevel(e.target.value)}>
                <option value="debug">debug (chi tiết để gỡ lỗi)</option>
                <option value="info">info (mặc định)</option>
                <option value="warn">warn (cảnh báo & lỗi)</option>
                <option value="error">error (chỉ lỗi)</option>
              </Select>
            </Field>
            <Button className="w-full" variant="default" onClick={() => patch({ ...Object.fromEntries(NUMBER_FIELDS.map(([k]) => [k, Number(values[k])])), logLevel }, "Đã lưu cài đặt")}>Lưu cài đặt</Button>
          </div>
        </Card>
        <Card className="grid content-start gap-2 py-3 text-[13px] md:py-3">
          <h3 className="m-0 text-sm font-semibold">Kết nối & bảo mật</h3>
          <p className="m-0">Server chỉ lắng nghe trên <code>127.0.0.1</code> và dữ liệu nằm ở <code>SQLite (channelcue.db)</code> (quyền 600).</p>
          <p className="m-0">Mỗi kênh đăng nhập trong app có hồ sơ trình duyệt riêng trên máy này. CORS chỉ mở cho localhost.</p>
          <div className="mt-1 flex flex-wrap gap-2"><a className={buttonVariants()} href="/api/state" target="_blank" rel="noreferrer">Xem state JSON</a><a className={buttonVariants()} href="/api/ops" target="_blank" rel="noreferrer">Xem ops JSON</a></div>
        </Card>
      </div>
      <Card className="grid gap-2"><h3 className="font-semibold">Sao lưu và khôi phục</h3><p className="text-sm text-muted-foreground">Trong ứng dụng desktop, mở menu khay ChannelCue và chọn Sao lưu dữ liệu hoặc Khôi phục dữ liệu. Backend sẽ dừng trước khi sao lưu/khôi phục, rồi được mở lại. Bản sao chứa cấu hình, phiên đăng nhập và dữ liệu khách hàng. Giữ trong thư mục riêng.</p><p className="text-sm text-muted-foreground">Khi chạy từ mã nguồn, tắt server rồi dùng lệnh node dist/backend/backup-cli.js create, verify hoặc restore kèm đường dẫn thư mục.</p></Card>
    </div>
  );
}
