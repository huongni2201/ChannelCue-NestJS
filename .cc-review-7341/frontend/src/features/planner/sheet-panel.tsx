import { useCallback, useState } from "react";
import { api as chatApi } from "@/features/chat-hub/api";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { toast } from "@/shared/ui/toast";

// Đường vòng khi nút "+" cạnh Dịch vụ không mở được hộp thoại.
const MANIFEST = JSON.stringify({
  timeZone: "Asia/Ho_Chi_Minh",
  dependencies: { enabledAdvancedServices: [{ userSymbol: "Drive", version: "v3", serviceId: "drive" }] },
  exceptionLogging: "STACKDRIVER",
  runtimeVersion: "V8",
}, null, 2);

export function SheetPanel({ onClose }: { onClose: () => void }) {
  const load = useCallback((signal: AbortSignal) => chatApi.postSheet.script(signal), []);
  const { data, error, loading, reload } = useRemote(load);
  const [manual, setManual] = useState("");

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setManual("");
      toast("Đã sao chép");
    } catch {
      setManual(text);
      toast("Không sao chép được, bôi đen mã bên dưới");
    }
  };

  return (
    <div className="mb-3 grid gap-3 rounded-xl border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Google Sheet · Soạn lịch đăng từ xa</h3>
          <p className="m-0 text-xs text-muted-foreground">Người khác điền giờ, nội dung, link Drive vào Sheet. Bạn chọn <b>duyet</b> thì app hẹn đăng. Máy này phải đang bật app.</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>Đóng</Button>
      </div>

      {error && <Alert variant="error">{error} <Button size="sm" variant="ghost" onClick={() => void reload()}>Thử lại</Button></Alert>}
      {data?.temporary && <Alert className="my-0">Địa chỉ app là tạm, đổi sau mỗi lần khởi động. Đặt BACKEND_URL trước khi dùng Sheet.</Alert>}

      <ol className="m-0 grid list-decimal gap-1 pl-5 text-[13px]">
        <li>Mở <a className="text-primary underline" href="https://script.google.com" target="_blank" rel="noreferrer">script.google.com</a>, tạo dự án mới, dán mã.</li>
        <li>Bên trái, bấm <b>+</b> cạnh <b>Dịch vụ</b>, thêm <b>Drive API</b>. Nút không hiện gì: vào Cài đặt dự án, bật hiện <code>appsscript.json</code>, rồi dán đè tệp đó.</li>
        <li>Chọn hàm <code>install</code>, bấm Chạy. Google báo chưa xác minh thì chọn Nâng cao, vào dự án, rồi cho phép.</li>
        <li>Mở hai link trong nhật ký. Chia sẻ Sheet và thư mục cho người soạn bài.</li>
        <li><b>Không chia sẻ dự án script</b>: mã có khoá của app.</li>
      </ol>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="default" disabled={loading || !data} onClick={() => data && void copy(data.script)}>{loading ? "Đang tải mã…" : "Sao chép mã"}</Button>
        <Button size="sm" variant="ghost" onClick={() => void copy(MANIFEST)}>Sao chép appsscript.json</Button>
      </div>
      {manual && <textarea readOnly aria-label="Mã để sao chép" className="h-40 w-full rounded-lg border bg-muted p-2 font-mono text-xs" value={manual} onFocus={(e) => e.currentTarget.select()} />}
    </div>
  );
}
