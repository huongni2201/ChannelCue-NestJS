import { useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import type { CannedReply } from "../types";
import { cn } from "@/shared/lib/utils";
import { useTemplateSuggestions } from "./use-template-suggestions";

type Draft = { text: string; asNote: boolean; sending: boolean };
const EMPTY: Draft = { text: "", asNote: false, sending: false };

export function Composer({ conversationKey, templates, onSent }: { conversationKey: string; templates: CannedReply[]; onSent: () => Promise<void> }) {
  // Ô soạn không được gắn lại khi đổi khách: chữ, chế độ ghi chú và lượt gửi phải gắn theo khoá cuộc chat.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const { text, asNote, sending } = drafts[conversationKey] ?? EMPTY;
  const update = (key: string, change: (draft: Draft) => Partial<Draft>) =>
    setDrafts((all) => { const draft = all[key] ?? EMPTY; return { ...all, [key]: { ...draft, ...change(draft) } }; });
  const setText = (value: string) => update(conversationKey, () => ({ text: value }));
  const suggest = useTemplateSuggestions(text, templates);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    const key = conversationKey;
    update(key, () => ({ sending: true, text: "" }));
    try {
      await (asNote ? api.inbox.addNote : api.inbox.send)(key, body);
      await onSent();
      toast(asNote ? "Đã lưu ghi chú — khách không thấy" : "Đã gửi — bot nghỉ cuộc này 2 giờ");
    } catch (e) { update(key, (draft) => ({ text: draft.text || body })); toast((e as Error).message); }
    update(key, () => ({ sending: false }));
  };

  const pick = (index: number) => {
    const chosen = suggest.suggestions[index];
    if (chosen) { setText(chosen.text); suggest.dismiss(); }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const native = event.nativeEvent;
    if (suggest.suggestions.length && ["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(event.key) && !native.isComposing) {
      event.preventDefault();
      if (event.key === "ArrowDown") suggest.move(1);
      else if (event.key === "ArrowUp") suggest.move(-1);
      else if (event.key === "Escape") suggest.dismiss();
      else pick(suggest.active);
      return;
    }
    // Vietnamese input methods can fire Enter twice (once when committing the composed text).
    if (event.key !== "Enter" || event.shiftKey || native.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) send();
  };

  return (
    <div className="relative flex gap-2 border-t bg-card px-3.5 py-2.5">
      {suggest.suggestions.length > 0 && (
        <ul role="listbox" className="absolute inset-x-3 bottom-full m-0 max-h-[220px] list-none overflow-auto rounded-[10px] border bg-card p-1 shadow-lg">
          {suggest.suggestions.map((template, index) => (
            <li key={index} role="option" aria-selected={index === suggest.active} onMouseDown={(e) => { e.preventDefault(); pick(index); }}
              className={cn("cursor-pointer rounded-md px-2.5 py-1.5 text-[13px] hover:bg-primary-soft", index === suggest.active && "bg-primary-soft")}><b>/{template.shortcut}</b> — {template.text.slice(0, 90)}</li>
          ))}
        </ul>
      )}
      <label className="flex cursor-pointer flex-col items-center gap-0.5 whitespace-nowrap text-[11px] text-muted-foreground" title="Ghi chú nội bộ: khách không thấy">
        <input type="checkbox" className="accent-primary" checked={asNote} onChange={(e) => update(conversationKey, () => ({ asNote: e.target.checked }))} />Ghi chú
      </label>
      <Textarea className={cn("h-11 min-h-11", asNote && "bg-note")} value={text} aria-label="Nội dung trả lời"
        onChange={(e) => { setText(e.target.value); suggest.reset(); }} onKeyDown={onKeyDown}
        placeholder="Trả lời khách… gõ / để chèn câu mẫu (Enter gửi, Shift+Enter xuống dòng)" />
      <Button variant="default" disabled={sending} onClick={send}>Gửi</Button>
    </div>
  );
}
