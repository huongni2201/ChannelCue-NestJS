import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { attempt, time, useBrain, type Note } from "./brain-data";
import { useArmed } from "@/shared/ui/action-button";

const PROVIDER_NAME: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", muse: "Muse (Meta)", agy: "Antigravity (agy)" };

export function BrainTab() {
  const { state } = useApp();
  const { brain, reload } = useBrain();
  const [form, setForm] = useState({ id: "", title: "", content: "" });

  if (!brain) return null;
  const provider = state?.settings?.aiUse?.write?.provider ?? state?.settings?.aiUse?.research?.provider ?? state?.settings?.aiProvider ?? "";
  const accountCount = provider ? (state?.accounts ?? []).filter((a) => a.platform === provider).length : 0;
  // agy không có tài khoản trong app.
  const aiReady = provider === "agy" || Boolean(provider && accountCount > 0);

  const saveNote = async () => {
    if (await attempt(() => api("POST", "/api/brain/notes", form))) { toast("Đã lưu ghi nhớ"); setForm({ id: "", title: "", content: "" }); await reload(); }
  };
  return (
    <div className="grid gap-3.5">
      <Card className="flex items-center gap-3">
        <div>
          <strong>AI trình duyệt</strong> <Badge variant={aiReady ? "ok" : "warn"}>{aiReady ? `${PROVIDER_NAME[provider] ?? provider} · sẵn sàng` : "chưa cấu hình"}</Badge>
          <div className="text-muted-foreground">
            {aiReady
              ? `Đang dùng ${PROVIDER_NAME[provider] ?? provider}${provider === "agy" ? "" : ` (${accountCount} tài khoản)`}. Đổi nhà cung cấp ở Thiết lập › Cài đặt.`
              : "Vào Thiết lập › Cài đặt để chọn nhà cung cấp AI (ChatGPT / Gemini / Muse) và thêm tài khoản."}
          </div>
        </div>
      </Card>
      <p className="text-muted-foreground">Mọi thứ ghi ở đây được đưa vào AI khi trả lời khách, viết content và nhắn remarketing. Thông tin thương hiệu chung sửa ở tab Trợ lý AI.</p>
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13px] font-semibold">Thêm ghi nhớ</h3>
        <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Tiêu đề, ví dụ: Bảng giá khoá học" />
        <Textarea rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Nội dung: giá, chính sách, câu hỏi thường gặp…" />
        <div><Button variant="default" size="sm" onClick={saveNote}>Lưu ghi nhớ</Button></div>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        {brain.notes.map((n) => <NoteCard key={n.id} note={n} onEdit={() => setForm({ id: n.id, title: n.title, content: n.content })} onDelete={async () => { if (await attempt(() => api("DELETE", `/api/brain/notes/${n.id}`))) await reload(); }} />)}
        {!brain.notes.length && <div className="py-6 text-center text-muted-foreground md:col-span-2">Chưa có ghi nhớ nào. Thêm giá, chính sách, FAQ để AI trả lời đúng.</div>}
      </div>
    </div>
  );
}

function NoteCard({ note: n, onEdit, onDelete }: { note: Note; onEdit: () => void; onDelete: () => void }) {
  const [armed, setArmed] = useArmed(); // delete needs a second click
  return (
    <Card className="grid gap-1.5">
      <strong>{n.title}</strong>
      <div className="text-muted-foreground">{time(n.at)}</div>
      <div className="max-h-40 overflow-auto whitespace-pre-wrap break-words">{n.content}</div>
      <div className="flex gap-1.5"><Button size="sm" onClick={onEdit}>Sửa</Button><Button size="sm" variant="ghost" onClick={() => (armed ? onDelete() : setArmed(true))}>{armed ? "Bấm lần nữa để xoá" : "Xoá"}</Button></div>
    </Card>
  );
}
