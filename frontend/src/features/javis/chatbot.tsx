import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { createStore } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { attempt, useBrain } from "./brain-data";
import { LoadFailed } from "@/shared/ui/load-failed";

interface Message { role: "user" | "assistant"; content: string }
// Kept in a store so the test conversation survives switching tabs.
const chatLog = createStore<Message[]>([]);

export function ChatbotTab() {
  const { brain, reload: reloadBrain, error: brainError } = useBrain();
  const log = chatLog.use();
  const [auto, setAuto] = useState(false);
  const [persona, setPersona] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (brain) { setAuto(brain.chatbot.autoSuggest); setPersona(brain.chatbot.persona); } }, [brain]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [log.length]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    chatLog.set((l) => [...l, { role: "user", content: text }]);
    setInput(""); setBusy(true);
    try {
      const r = await api<{ text: string }>("POST", "/api/chatbot/test", { messages: chatLog.get() });
      chatLog.set((l) => [...l, { role: "assistant", content: r.text }]);
    } catch (e) { chatLog.set((l) => l.slice(0, -1)); setInput(text); toast((e as Error).message); } finally { setBusy(false); }
  };

  if (!brain) return brainError ? <LoadFailed error={brainError} retry={reloadBrain} /> : null;
  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Cài đặt chatbot</h3>
        <Checkbox checked={auto} onChange={(e) => setAuto(e.target.checked)}>Tự soạn gợi ý trả lời cho tin mới trong Hộp thư (vẫn chờ bạn bấm gửi)</Checkbox>
        <Textarea aria-label="Giọng và cách xưng hô" rows={2} value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="Giọng và cách xưng hô, ví dụ: xưng em, gọi anh/chị, thân thiện" />
        <div><Button variant="default" size="sm" onClick={async () => { if (await attempt(() => api("PATCH", "/api/brain/chatbot", { autoSuggest: auto, persona }))) toast("Đã lưu"); }}>Lưu</Button></div>
      </Card>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Thử giọng chatbot Social</h3>
        <p className="m-0 text-muted-foreground">Trả lời bằng AI đã chọn, dựa trên Bộ não ({brain.notes.filter((n) => n.forCustomers).length}/{brain.notes.length} ghi nhớ được nói với khách). Đây không phải bot Kênh Chat: thử bot đó ở mục Thử bot.</p>
        <div className="grid max-h-80 gap-1.5 overflow-auto rounded-lg bg-muted p-2.5">
          {log.length ? log.map((m, i) => <div key={i} className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3 py-1.5", m.role === "user" ? "justify-self-end bg-primary text-primary-foreground" : "bg-card")}>{m.content}</div>) : <div className="text-muted-foreground">Gõ thử câu khách hay hỏi.</div>}
          <div ref={end} />
        </div>
        <div className="flex gap-2">
          <Input aria-label="Câu hỏi thử chatbot" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void send(); }} placeholder="Ví dụ: Khoá học giá bao nhiêu?" />
          <Button variant="default" size="sm" disabled={busy} onClick={send}>Gửi</Button>
        </div>
      </Card>
    </div>
  );
}
