import { Button } from "@/shared/ui/button";
import { useState } from "react";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { attempt, time, useBrain, type Note } from "./brain-data";
import { useArmed } from "@/shared/ui/action-button";
import { LoadFailed } from "@/shared/ui/load-failed";

export function BrainTab() {
  const { brain, reload, error: brainError } = useBrain();
  const reloadBrain = reload;
  const [form, setForm] = useState({ id: "", title: "", content: "", forCustomers: false });

  if (!brain) return brainError ? <LoadFailed error={brainError} retry={reloadBrain} /> : null;
  const saveNote = async () => {
    if (await attempt(() => api("POST", "/api/brain/notes", form))) { toast("Đã lưu ghi nhớ"); setForm({ id: "", title: "", content: "", forCustomers: false }); await reload(); }
  };
  return (
    <div className="grid gap-3.5">
      <Card className="flex items-center gap-3">
        <div>
          <strong>AI viết bài</strong>
          <div className="text-muted-foreground">Chọn nhà cung cấp cho Viết bài (Javis) trong Thiết lập › Cài đặt.</div>
        </div>
      </Card>
      <p className="text-muted-foreground">Chỉ ghi nhớ được đánh dấu “Được nói với khách” mới đưa vào AI khi trả lời khách, viết bài và nhắn remarketing; còn lại là ghi chú nội bộ. Thông tin thương hiệu chung sửa ở tab Hồ sơ thương hiệu.</p>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Thêm ghi nhớ</h3>
        <Input aria-label="Tiêu đề ghi nhớ" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Tiêu đề, ví dụ: Bảng giá khoá học" />
        <Textarea aria-label="Nội dung ghi nhớ" rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Nội dung: giá, chính sách, câu hỏi thường gặp…" />
        <Checkbox checked={form.forCustomers} onChange={(e) => setForm({ ...form, forCustomers: e.target.checked })}>Được nói với khách (đừng chọn cho giá vốn, giá sàn, ghi chú riêng)</Checkbox>
        <div><Button variant="default" size="sm" onClick={saveNote}>Lưu ghi nhớ</Button></div>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        {brain.notes.map((n) => <NoteCard key={n.id} note={n} onEdit={() => setForm({ id: n.id, title: n.title, content: n.content, forCustomers: n.forCustomers === true })} onDelete={async () => { if (await attempt(() => api("DELETE", `/api/brain/notes/${n.id}`))) await reload(); }} />)}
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
      <div className="text-muted-foreground">{time(n.at)} · {n.forCustomers ? "Được nói với khách" : "Chỉ nội bộ, AI không dùng"}</div>
      <div className="max-h-40 overflow-auto whitespace-pre-wrap break-words">{n.content}</div>
      <div className="flex gap-1.5"><Button size="sm" onClick={onEdit}>Sửa</Button><Button size="sm" variant="ghost" onClick={() => (armed ? onDelete() : setArmed(true))}>{armed ? "Bấm lần nữa để xoá" : "Xoá"}</Button></div>
    </Card>
  );
}
