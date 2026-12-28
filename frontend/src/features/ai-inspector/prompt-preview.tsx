import { useRef, useState, type FormEvent } from "react";
import type { PlaygroundDraft, PlaygroundResult } from "@shared/ai-inspector";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Field, Textarea } from "@/shared/ui/input";
import { inspectorApi } from "./api";
import { Failure, goToPage } from "./parts";
import { seedPlayground } from "./store";
import { PreviewResult } from "./preview-result";

/** "Xem trước Prompt" cho bản nháp CHƯA LƯU. Kết quả bị bỏ khi đóng nên không bao giờ lệch bản nháp. */
export function PromptPreviewButton({ scope, draft }: { scope: string; draft: Omit<Partial<PlaygroundDraft>, "scope" | "message"> }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PlaygroundResult | null>(null);
  const latest = useRef(0);
  const close = () => { latest.current++; setOpen(false); setBusy(false); setResult(null); setError(""); };
  const run = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    const id = ++latest.current;
    try {
      const next = await inspectorApi.preview(scope, { ...draft, message: message.trim() });
      if (id === latest.current) setResult(next);
    } catch (e) { if (id === latest.current) setError((e as Error).message); }
    finally { if (id === latest.current) setBusy(false); }
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Xem trước Prompt</Button>
      <Button variant="ghost" onClick={() => { seedPlayground({ scope, override: draft }); goToPage("ai-inspector:playground"); }}>Thử trong Playground</Button>
      <Dialog discardable open={open} onClose={close} label="Xem trước Prompt" className="w-[min(96vw,860px)] text-left">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Xem trước Prompt</h2>
          <Button size="sm" variant="ghost" onClick={close}>Đóng</Button>
        </div>
        <form onSubmit={(e) => void run(e)}>
          <Field label="Tin nhắn giả của khách" className="mt-0"><Textarea required autoFocus value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ví dụ: Shop còn cây kim tiền không?" /></Field>
          <div className="my-2"><Button type="submit" variant="default" disabled={busy || !message.trim()}>{busy ? "Đang dựng…" : "Dựng prompt"}</Button></div>
        </form>
        {error && <Failure message={error} />}
        {result && <PreviewResult result={result} />}
      </Dialog>
    </>
  );
}
