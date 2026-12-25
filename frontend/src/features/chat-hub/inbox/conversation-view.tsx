import { useState, type RefObject } from "react";
import { toast } from "@/shared/ui/toast";
import { InspectorDrawer } from "@/features/ai-inspector/drawer";
import { api } from "../api";
import { useApp } from "../context";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { Textarea } from "@/shared/ui/input";
import { formatShortTime } from "../format";
import type { Conversation, Message } from "../types";
import { cn } from "@/shared/lib/utils";
import { Composer } from "./composer";
import { BUBBLE_STYLES, ROLE_LABELS, parseTagIds } from "./constants";
import { ConversationHeader } from "./conversation-header";

/** Run a server action, reload the open conversation, then toast `message` (skipped when empty). */
export type RunAction = (action: () => Promise<unknown>, message: string, keepScroll?: boolean) => void;

interface Props {
  conversation: Conversation;
  messages: Message[];
  messagesEl: RefObject<HTMLDivElement | null>;
  memory: { text: string; setText: (value: string) => void; summary: string; inputRef: RefObject<HTMLTextAreaElement | null>; known: () => string[]; markSaved: () => void };
  run: RunAction;
  onBack: () => void;
  onSent: () => Promise<void>;
}

const MEMORY_PLACEHOLDER = "Tên: Chị Lan\nSĐT: 0901234567\nGhi chú: khách sỉ, hay mua cây lớn";

/** Parse "Field: value" lines into the object the API stores. */
const parseMemory = (text: string) => Object.fromEntries(
  text.split("\n").map((line) => line.split(":")).filter((parts) => parts.length >= 2 && parts[0].trim())
    .map(([field, ...value]) => [field.trim(), value.join(":").trim()]));

export function ConversationView({ conversation: c, messages, messagesEl, memory, run, onBack, onSent }: Props) {
  const { tags, templates } = useApp();
  const activeTagIds = parseTagIds(c.tags);
  const [inspecting, setInspecting] = useState<number | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConversationHeader conversation={c} onBack={onBack} run={run} />
      <div className="flex flex-wrap gap-1.5 border-b bg-card px-[18px] py-1.5" role="group" aria-label="Thẻ khách">
        {tags.map((tag) => {
          const on = activeTagIds.includes(tag.id);
          return (
            <button key={tag.id} aria-pressed={on} className="rounded-full border px-2.5 py-0.5 text-xs" style={on ? { background: tag.color, color: "#fff", borderColor: "transparent" } : { color: tag.color }}
              onClick={() => run(() => api.inbox.setTags(c.key, on ? activeTagIds.filter((id) => id !== tag.id) : [...activeTagIds, tag.id]), "", true)}>{on ? "✓ " : "+ "}{tag.name}</button>
          );
        })}
      </div>
      <details className="border-b bg-card px-[18px] py-2">
        <summary className="flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-muted-foreground"><Icon name="brain" size={14} className="text-primary" />Ghi nhớ về khách <span className="font-normal">{memory.summary}</span></summary>
        <p className="my-1.5 text-[13px] text-muted-foreground">Bot tự ghi SĐT, email, tên, địa chỉ khi khách nhắn và dùng ở mọi lượt sau. Mỗi dòng <code>Mục: nội dung</code>.</p>
        <Textarea ref={memory.inputRef} className="min-h-[70px]" value={memory.text} onChange={(e) => memory.setText(e.target.value)} placeholder={MEMORY_PLACEHOLDER} />
        <div className="mt-1.5"><Button size="sm" onClick={() => {
          const bad = memory.text.split("\n").find((line) => line.trim() && !/^[^:]*\S[^:]*:/.test(line));
          if (bad) return toast(`Chưa lưu. Mỗi dòng cần dạng "Mục: nội dung": ${bad}`);
          memory.inputRef.current?.blur();
          run(async () => { await api.inbox.saveMemory(c.key, parseMemory(memory.text), memory.known()); memory.markSaved(); }, "Đã lưu ghi nhớ");
        }}>Lưu ghi nhớ</Button></div>
      </details>
      <div ref={messagesEl} aria-live="polite" className="flex flex-1 flex-col gap-2 overflow-auto p-[18px]">
        {messages.map((message, index) => (
          <div key={index} className={cn("max-w-[min(560px,80%)] whitespace-pre-wrap break-words rounded-[14px] px-3 py-2 text-sm", BUBBLE_STYLES[message.role])}>
            {message.text}
            <small className="mt-[3px] block text-[11px] opacity-75">{ROLE_LABELS[message.role] ? ROLE_LABELS[message.role] + " · " : ""}{formatShortTime(message.sent_at)}{message.source ? " · " + message.source : ""}</small>
            {message.role === "bot" && message.id !== undefined && (
              <button type="button" onClick={() => setInspecting(message.id ?? null)} className="mt-1.5 flex cursor-pointer items-center gap-1 rounded-md border border-primary/30 bg-card px-2 py-0.5 text-[11.5px] font-medium text-accent hover:border-primary">
                <Icon name="activity" size={12} />Kiểm tra AI
              </button>
            )}
          </div>
        ))}
      </div>
      <Composer conversationKey={c.key} templates={templates} onSent={onSent} />
      <InspectorDrawer target={inspecting === null ? null : { messageId: inspecting, conversationId: c.key }} onClose={() => setInspecting(null)} />
    </div>
  );
}
