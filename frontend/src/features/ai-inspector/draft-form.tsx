// Các ô của một PlaygroundDraft, dùng cho Playground và đầu vào của test case.
import { useState, type ReactNode } from "react";
import type { PlaygroundDraft } from "@shared/ai-inspector";
import { Button } from "@/shared/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/input";
import { formatPairs, parseObject, parsePairs, SOURCES, type SourceKey } from "./playground-draft";

/** Ô chữ được phân tích thành dữ liệu; sai dạng thì báo bằng kiểm tra của trình duyệt và giữ giá trị hợp lệ gần nhất. */
function Parsed<T>({ label, initial, parse, onValue, error, placeholder }: { label: ReactNode; initial: string; parse: (text: string) => T | null; onValue: (value: T) => void; error: string; placeholder?: string }) {
  const [text, setText] = useState(initial);
  const invalid = parse(text) === null;
  return (
    <Field label={label}>
      <Textarea className="min-h-[60px] font-mono text-[12.5px]" placeholder={placeholder} value={text} aria-invalid={invalid}
        ref={(el) => el?.setCustomValidity(invalid ? error : "")}
        onChange={(e) => { setText(e.target.value); const value = parse(e.target.value); if (value !== null) onValue(value); }} />
      {invalid && <span className="text-[12px] text-destructive">{error}</span>}
    </Field>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="mt-4 min-w-0 rounded-lg border px-3 pb-3 pt-1">
    <legend className="px-1 text-[13px] font-semibold">{title}</legend>
    {children}
  </fieldset>
);

interface Props {
  draft: PlaygroundDraft;
  onChange: (draft: PlaygroundDraft) => void;
  models?: string[];
  /** Có `onOff` thì hiện công tắc bật/tắt nguồn ngữ cảnh. */
  off?: SourceKey[];
  onOff?: (off: SourceKey[]) => void;
}

export function DraftForm({ draft, onChange, models = [], off = [], onOff }: Props) {
  const set = (patch: Partial<PlaygroundDraft>) => onChange({ ...draft, ...patch });
  const number = (value: string) => value === "" ? Number.NaN : Number(value);
  const shown = (value: number) => Number.isNaN(value) ? "" : value;
  return (
    <div className="min-w-0">
      <Field label="Tin nhắn thử" className="mt-0"><Textarea required value={draft.message} onChange={(e) => set({ message: e.target.value })} placeholder="Ví dụ: Shop còn cây kim tiền không?" /></Field>
      <Field label="Prompt / persona"><Textarea className="min-h-[140px]" value={draft.persona} onChange={(e) => set({ persona: e.target.value })} /></Field>

      {onOff && (
        <Group title="Nguồn ngữ cảnh gửi kèm">
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {SOURCES.map(([key, label]) => <Checkbox key={key} checked={!off.includes(key)} onChange={(e) => onOff(e.target.checked ? off.filter((k) => k !== key) : [...off, key])}>{label}</Checkbox>)}
          </div>
        </Group>
      )}

      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Model"><Input list="inspector-models" placeholder="Theo cấu hình" value={draft.model} onChange={(e) => set({ model: e.target.value })} /></Field>
        <Field label="Max tokens"><Input type="number" required min={1} step={1} value={shown(draft.maxTokens)} onChange={(e) => set({ maxTokens: number(e.target.value) })} /></Field>
        {draft.temperature !== null && (
          <Field label="Temperature"><Input type="number" required min={0} max={2} step="any" value={shown(draft.temperature)} onChange={(e) => set({ temperature: number(e.target.value) })} /></Field>
        )}
        <Field label="Số tin lịch sử tối đa"><Input type="number" required min={0} step={1} value={shown(draft.historyLimit)} onChange={(e) => set({ historyLimit: number(e.target.value) })} /></Field>
        <Field label="Tên người gửi (giả)"><Input value={draft.senderName} onChange={(e) => set({ senderName: e.target.value })} /></Field>
        <Field label="Kênh"><Input value={draft.channel} onChange={(e) => set({ channel: e.target.value })} /></Field>
      </div>
      <datalist id="inspector-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
      {draft.temperature === null && <p className="mt-1 text-[12px] text-muted-foreground">Model/đường gọi này không hỗ trợ temperature.</p>}

      <Group title={`Lịch sử chat giả (${draft.history.length})`}>
        {draft.history.map((h, i) => (
          <div key={i} className="mt-2 flex flex-wrap items-start gap-2">
            <Select className="w-auto" aria-label={`Vai của tin ${i + 1}`} value={h.role} onChange={(e) => set({ history: draft.history.map((x, at) => at === i ? { ...x, role: e.target.value === "assistant" ? "assistant" : "user" } : x) })}>
              <option value="user">Khách</option><option value="assistant">Bot</option>
            </Select>
            <Textarea className="min-h-9 min-w-[160px] flex-1" rows={1} aria-label={`Nội dung tin ${i + 1}`} value={h.content} onChange={(e) => set({ history: draft.history.map((x, at) => at === i ? { ...x, content: e.target.value } : x) })} />
            <Button size="sm" variant="ghost" aria-label={`Xoá tin ${i + 1}`} onClick={() => set({ history: draft.history.filter((_, at) => at !== i) })}>Xoá</Button>
          </div>
        ))}
        <Button className="mt-2" size="sm" onClick={() => set({ history: [...draft.history, { role: "user", content: "" }] })}>Thêm tin giả</Button>
      </Group>

      <Group title={`Đoạn tài liệu RAG (${draft.passages.filter((p) => p.enabled).length}/${draft.passages.length} được chọn)`}>
        {draft.passages.map((p, i) => {
          const patch = (next: Partial<typeof p>) => set({ passages: draft.passages.map((x, at) => at === i ? { ...x, ...next } : x) });
          return (
            <div key={i} className="mt-2 rounded-lg border px-2 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox checked={p.enabled} onChange={(e) => patch({ enabled: e.target.checked })}>Dùng đoạn {i + 1}</Checkbox>
                <Input className="min-w-[140px] flex-1" aria-label={`Nguồn đoạn ${i + 1}`} value={p.source} onChange={(e) => patch({ source: e.target.value })} />
                <Button size="sm" variant="ghost" aria-label={`Xoá đoạn ${i + 1}`} onClick={() => set({ passages: draft.passages.filter((_, at) => at !== i) })}>Xoá</Button>
              </div>
              <Textarea className="mt-2 min-h-[60px]" aria-label={`Nội dung đoạn ${i + 1}`} value={p.text} onChange={(e) => patch({ text: e.target.value })} />
            </div>
          );
        })}
        <Button className="mt-2" size="sm" onClick={() => set({ passages: [...draft.passages, { source: "sample-passage.txt", text: "", enabled: true }] })}>Thêm đoạn giả</Button>
      </Group>

      <Parsed label="Hồ sơ doanh nghiệp (mỗi dòng “khoá: giá trị”)" initial={formatPairs(draft.businessProfile)} parse={parsePairs} error="Mỗi dòng cần dạng “khoá: giá trị”."
        onValue={(v) => set({ businessProfile: Object.keys(v).length ? v : null })} />
      <Parsed label="Bộ nhớ khách giả (mỗi dòng “khoá: giá trị”)" initial={formatPairs(draft.memory)} parse={parsePairs} error="Mỗi dòng cần dạng “khoá: giá trị”." onValue={(memory) => set({ memory })} />
      <Parsed label="Kết quả công cụ giả (JSON, không chạy công cụ thật)" initial={Object.keys(draft.toolResults).length ? JSON.stringify(draft.toolResults, null, 2) : ""}
        parse={parseObject} error="Cần là một object JSON." placeholder='{"tao_don": {"ok": false}}' onValue={(toolResults) => set({ toolResults })} />
    </div>
  );
}
