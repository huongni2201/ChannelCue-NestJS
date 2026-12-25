import { useState } from "react";
import { api } from "./api";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { PageShell } from "./page-shell";

export function BotTesterPage() {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState("");
  const ask = async () => {
    setResult("Đang trả lời…");
    try {
      const { reply, sources, reason, passages } = await api.botTest.ask(question);
      const used = passages.length ? "Đoạn tài liệu đã dùng:\n" + passages.map((p) => `[${p.source}] ${p.text}`).join("\n\n")
        : sources.length ? "Dựa trên: " + sources.join(", ") : "(không dùng tài liệu nào)";
      setResult([reply || "(bot không trả lời)", reason && "Lý do: " + reason, used].filter(Boolean).join("\n\n"));
    } catch (e) { setResult((e as Error).message); }
  };
  return (
    <PageShell title="Thử bot" description="Gõ như khách hàng để xem bot trả lời thế nào trước khi bật cho khách thật. Lượt thử vẫn tính token.">
      <Card className="mt-4">
        <Input placeholder="shop có giao hàng tỉnh không?" aria-label="Câu hỏi thử" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
        <div className="mt-3"><Button variant="default" onClick={ask}>Gửi thử</Button></div>
        <p role="status" className="mt-3 whitespace-pre-wrap break-words">{result}</p>
      </Card>
    </PageShell>
  );
}
