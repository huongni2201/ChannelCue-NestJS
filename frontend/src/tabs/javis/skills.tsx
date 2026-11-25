import { navigateTo } from "@/lib/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { createStore } from "@/lib/store";
import { attempt, useBrain } from "./brain-data";

/** Skill picked with "Dùng để viết"; the write page reads it. */
export const selectedSkill = createStore("");

export function SkillsTab() {
  const { brain, reload } = useBrain();
  const [form, setForm] = useState({ id: "", name: "", desc: "", prompt: "" });
  if (!brain) return null;

  const save = async () => {
    if (await attempt(() => api("POST", "/api/brain/skills", form))) { toast("Đã lưu kỹ năng"); setForm({ id: "", name: "", desc: "", prompt: "" }); await reload(); }
  };
  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Tạo kỹ năng</h3>
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Tên kỹ năng" />
        <Input value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="Mô tả ngắn" />
        <Textarea rows={3} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="Hướng dẫn cho AI: viết gì, dài bao nhiêu, giọng thế nào" />
        <div><Button variant="default" size="sm" onClick={save}>Lưu kỹ năng</Button></div>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        {brain.skills.map((s) => (
          <Card key={s.id} className="grid gap-1.5">
            <div><strong>{s.name}</strong> {s.builtin ? <Badge>có sẵn</Badge> : <Badge variant="info">của bạn</Badge>}</div>
            <div className="text-muted-foreground">{s.desc}</div>
            <div className="max-h-40 overflow-auto whitespace-pre-wrap break-words">{s.prompt}</div>
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => { selectedSkill.set(s.id); navigateTo("jv-write"); }}>Dùng để viết</Button>
              {!s.builtin && <>
                <Button size="sm" onClick={() => setForm({ id: s.id, name: s.name, desc: s.desc ?? "", prompt: s.prompt })}>Sửa</Button>
                <Button size="sm" variant="ghost" onClick={async () => { if (await attempt(() => api("DELETE", `/api/brain/skills/${s.id}`))) await reload(); }}>Xoá</Button>
              </>}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
