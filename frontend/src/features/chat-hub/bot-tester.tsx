import { useRef, useState } from "react";
import { api } from "./api";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { PageShell } from "./page-shell";

export function BotTesterPage() {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const ask = async () => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    setResult("Đang trả lời…");
    try {
      const { reply, sources, reason, passages } = await api.botTest.ask(question);
      const used = passages.length ? "Đoạn tài liệu đã dùng:\n" + passages.map((p) => `[${p.source}] ${p.text}`).join("\n\n")
        : sources.length ? "Dựa trên: " + sources.join(", ") : "(không dùng tài liệu nào)";
      setResult([reply || "(bot không trả lời)", reason && "Lý do: " + reason, used].filter(Boolean).join("\n\n"));
    } catch (e) { setResult((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return (
    <PageShell title="Thử bot" description="Gõ như khách hàng để xem bot trả lời thế nào trước khi bật cho khách thật. Lượt thử vẫn tính token.">
      <Card className="mt-4">
        <Input placeholder="shop có giao hàng tỉnh không?" aria-label="Câu hỏi thử" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
        <div className="mt-3"><Button variant="default" disabled={busy} onClick={ask}>Gửi thử</Button></div>
        <p role="status" className="mt-3 whitespace-pre-wrap break-words">{result}</p>
      </Card>
    </PageShell>
  );
}
