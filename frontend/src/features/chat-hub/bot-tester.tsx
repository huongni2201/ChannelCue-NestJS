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
      const { reply, sources } = await api.botTest.ask(question);
      setResult((reply || "(bot không trả lời — kiểm tra: bot đang bật, API key, giờ hoạt động)") + (sources.length ? "\n\nDựa trên tài liệu: " + sources.join(", ") : "\n\n(không dùng tài liệu nào)"));
    } catch (e) { setResult((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return (
    <PageShell title="Thử bot" description="Gõ như khách hàng để xem bot trả lời thế nào trước khi bật cho khách thật. Lượt thử vẫn tính token.">
      <Card className="mt-4">
        <Input placeholder="shop có giao hàng tỉnh không?" aria-label="Câu hỏi thử" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
        <div className="mt-3"><Button variant="default" disabled={busy} onClick={ask}>Gửi thử</Button></div>
        <p role="status" className="mt-3 whitespace-pre-wrap">{result}</p>
      </Card>
    </PageShell>
  );
}
