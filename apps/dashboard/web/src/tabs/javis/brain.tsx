import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { attempt, time, useBrain, type Note } from "./brain-data";
import { useArmed } from "@/components/action-button";

interface Model { id: string; name?: string; free?: boolean; creditsTurn?: number; unknown?: boolean }
interface Revid { hasKey?: boolean; base?: string; keySource?: string; balance?: number; modelList?: Model[] }

const modelLabel = (m: Model) => (m.unknown ? `${m.id} (không còn trong danh mục)` : m.free ? `${m.name || m.id} — miễn phí` : `${m.name || m.id} — ~${m.creditsTurn ?? "?"} credit`);

export function BrainTab() {
  const { brain, reload } = useBrain();
  const [revid, setRevid] = useState<Revid | null | undefined>(undefined);
  const [model, setModel] = useState("");
  const [form, setForm] = useState({ id: "", title: "", content: "" });
  useEffect(() => { api<Revid>("GET", "/api/revidapi").then(setRevid).catch(() => setRevid(null)); }, []);
  useEffect(() => { if (brain) setModel(brain.model ?? ""); }, [brain?.model]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!brain || revid === undefined) return null;
  const models = (revid?.modelList ?? []).filter((m) => m.id !== "codex-auto-review");
  if (!models.length) models.push({ id: "", name: "(chưa đọc được danh mục model)" });
  if (brain.model && !models.some((m) => m.id === brain.model)) models.unshift({ id: brain.model, name: brain.model, unknown: true });

  const saveNote = async () => {
    if (await attempt(() => api("POST", "/api/brain/notes", form))) { toast("Đã lưu ghi nhớ"); setForm({ id: "", title: "", content: "" }); await reload(); }
  };
  return (
    <div className="grid gap-3.5">
      <Card className="flex items-center gap-3">
        <div>
          <strong>RevidAPI</strong> <Badge variant={revid?.hasKey ? "ok" : "error"}>{revid?.hasKey ? "đã kết nối" : "chưa có key"}</Badge>
          <div className="text-muted-foreground">
            Cổng: {revid?.base || "—"} · key lấy từ: {revid?.keySource || "—"} · số dư: <b>{revid?.balance != null ? `${Number(revid.balance).toLocaleString("vi-VN")} credit` : "—"}</b> · model:{" "}
            <Select className="inline-block w-auto" value={model} onChange={async (e) => { const v = e.target.value; setModel(v); if (await attempt(() => api("PATCH", "/api/agent", { model: v }))) toast("Đã đổi model"); }}>
              {models.map((m) => <option key={m.id} value={m.id}>{modelLabel(m)}</option>)}
            </Select>
          </div>
        </div>
      </Card>
      <p className="text-muted-foreground">Mọi thứ ghi ở đây được đưa vào AI khi trả lời khách, viết content và nhắn remarketing. Thông tin thương hiệu chung sửa ở tab Trợ lý AI.</p>
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Thêm ghi nhớ</h3>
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
