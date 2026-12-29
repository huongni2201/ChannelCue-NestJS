import { useState } from "react";
import { call } from "../api";
import { Icon } from "../components/icons";
import { Button } from "../components/ui";

/** Lấy đúng prompt máy chủ sẽ gửi AI rồi chép vào clipboard. */
export function CopyPromptButton({ kind, body, disabled }: { kind: "sheet" | "scene"; body: () => Record<string, unknown>; disabled?: boolean }) {
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  async function copy() {
    setBusy(true);
    setStatus("");
    setManual("");
    try {
      const { prompt } = await call<{ prompt: string }>("create/prompt-preview", { kind, ...body() });
      try {
        await navigator.clipboard.writeText(prompt);
        setStatus("Đã sao chép prompt.");
      } catch {
        setManual(prompt);
        setStatus("Không sao chép được. Bôi đen chữ bên dưới rồi bấm Ctrl+C.");
      }
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" size="sm" disabled={disabled || busy} onClick={() => void copy()}>
        <Icon name="copy" size={14} />
        Copy prompt
      </Button>
      {status && <small className="ccMuted" role="status">{status}</small>}
      {manual && <textarea readOnly rows={6} style={{ width: "100%" }} aria-label="Prompt gửi AI" value={manual} onFocus={(e) => e.target.select()} />}
    </>
  );
}
