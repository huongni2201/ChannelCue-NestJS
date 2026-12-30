import { useState, type FormEvent } from "react";
import { call, type Capabilities } from "./api";
import { Icon } from "./components/icons";
import { Alert, Button } from "./components/ui";
import { VoiceField } from "./components/voice-field";

/** Tải một video tham khảo rồi dựng lại bằng tiếng Việt: Gemini viết lời, app tự cắt và đọc. */
export function RemixForm({ link, frame, capabilities, onOpenLibrary }: { link: string; frame: number; capabilities?: Capabilities; onOpenLibrary: () => void }) {
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState({ product: "", sales: "", cta: "", voice: "" });
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call("remix", { url: link, frame, rights, ...brief });
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không gửi được");
    }
    setBusy(false);
  }

  if (sent) {
    return (
      <Alert variant="success">
        Đã xếp việc tải và dựng lại (có thể mất vài phút).{" "}
        <Button type="button" variant="outline" size="sm" onClick={onOpenLibrary}>Xem ở Thư viện video</Button>
      </Alert>
    );
  }
  return (
    <div className="remixBox">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="scissors" size={13} />
        Tải và dựng lại
      </Button>
      {open && (
        <form onSubmit={submit} className="formStack">
          <p className="ccMuted">Video được tải lên Gemini bằng tài khoản của bạn để viết lời tiếng Việt. Sau đó máy bạn cắt lại, bỏ tiếng gốc, thêm giọng đọc và phụ đề mới. Để trống ba ô dưới thì giữ nội dung gốc.</p>
          <label className="ccField">
            Sản phẩm của bạn
            <input value={brief.product} maxLength={200} onChange={(e) => setBrief({ ...brief, product: e.target.value })} />
          </label>
          <label className="ccField">
            Lời bán hàng
            <textarea rows={3} value={brief.sales} maxLength={3000} onChange={(e) => setBrief({ ...brief, sales: e.target.value })} />
          </label>
          <label className="ccField">
            Lời kêu gọi mua
            <input value={brief.cta} maxLength={500} onChange={(e) => setBrief({ ...brief, cta: e.target.value })} />
          </label>
          <VoiceField capabilities={capabilities} value={brief.voice} onChange={(voice) => setBrief({ ...brief, voice })} />
          <label className="remixRights">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>Tôi có quyền dùng video này</span>
          </label>
          {error && <Alert variant="error">{error}</Alert>}
          <div className="ccActions">
            <Button type="submit" size="sm" disabled={busy || !rights}>{busy ? "Đang gửi…" : "Bắt đầu"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
