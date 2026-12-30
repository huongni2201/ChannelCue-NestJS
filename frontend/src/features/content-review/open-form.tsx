import { useState, type FormEvent } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { DEFAULT_LIMIT, MAX_FIXES, MAX_LIMIT, PLAN_KEYS, PLAN_LABELS, type PlanFields } from "@shared/content-review";
import { ContentPicker } from "@/features/planner/content-picker";
import { contentOf } from "@shared/post-content";
import { openSession, readIdeas, saveContent, type Idea } from "./api";
import { Connections } from "./connections";

export function OpenForm({ ideaId, onOpened, onBack }: { ideaId: string; onOpened: (sessionId: string) => void; onBack: () => void }) {
  const ideas = useRemote(readIdeas);
  const idea = ideas.data?.find((i) => i.id === ideaId);
  return (
    <div className="grid gap-3.5">
      <div><Button size="sm" variant="ghost" onClick={onBack}>← Danh sách</Button></div>
      {ideas.error && <Alert variant="error">{ideas.error} <Button size="sm" onClick={ideas.reload}>Thử lại</Button></Alert>}
      {ideas.data && !idea && <Alert>Không còn thấy ý tưởng này.</Alert>}
      {idea && <PlanForm idea={idea} onOpened={onOpened} />}
      <Connections />
    </div>
  );
}

export function PlanInputs({ plan, onChange }: { plan: PlanFields; onChange: (next: PlanFields) => void }) {
  return (
    <>
      {PLAN_KEYS.map((key) => (
        <Field key={key} label={PLAN_LABELS[key]}>
          {key === "title"
            ? <Input maxLength={2000} value={plan[key]} onChange={(e) => onChange({ ...plan, [key]: e.target.value })} />
            : <Textarea maxLength={2000} rows={2} className="min-h-0" value={plan[key]} onChange={(e) => onChange({ ...plan, [key]: e.target.value })} />}
        </Field>
      ))}
    </>
  );
}

function PlanForm({ idea, onOpened }: { idea: Idea; onOpened: (sessionId: string) => void }) {
  const [plan, setPlan] = useState<PlanFields>({ title: idea.title, angle: idea.angle, audience: "", goal: "", measure: "", message: "", materials: "", keep: "" });
  const [content, setContent] = useState(contentOf(idea));
  const [mode, setMode] = useState<"ask" | "auto">("ask");
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await saveContent(idea.id, content);
      onOpened((await openSession({ ideaId: idea.id, plan, mode, limit })).session.id);
    }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <Card>
      <form onSubmit={submit}>
        <h3 className="m-0 text-sm font-semibold">Kế hoạch V1</h3>
        <ContentPicker value={content} onChange={setContent} disabled={busy} />
        {content.contentType === "video" && <p className="m-0 text-xs text-muted-foreground">Hội đồng viết caption. Kịch bản và video làm ở Video Studio, gắn video ở Chờ duyệt.</p>}
        <PlanInputs plan={plan} onChange={setPlan} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cách chỉnh sửa">
            <Select value={mode} onChange={(e) => setMode(e.target.value as "ask" | "auto")}>
              <option value="ask">Hỏi trước khi sửa</option>
              <option value="auto">Tự động sửa đến khi đồng thuận (tối đa {MAX_FIXES} lần)</option>
            </Select>
          </Field>
          <Field label="Số lượt AI tối đa">
            <Input type="number" min={1} max={MAX_LIMIT} required value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
          </Field>
        </div>
        <Alert variant="info">AI đám mây nhận: kế hoạch và tư liệu bạn nhập, nguồn của ý tưởng, hồ sơ thương hiệu, ý kiến và chỉ đạo của bạn. Số điện thoại được che.</Alert>
        {error && <Alert variant="error">{error}</Alert>}
        <Button type="submit" variant="default" disabled={busy}>{busy ? "Đang mở…" : "Mở hội đồng"}</Button>
      </form>
    </Card>
  );
}
