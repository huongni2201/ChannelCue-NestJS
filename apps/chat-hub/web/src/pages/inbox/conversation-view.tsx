import { Fragment, type RefObject } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { formatDay, formatShortTime } from "@/lib/format";
import type { Conversation, Message } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ConversationAvatar } from "./avatar";
import { Composer } from "./composer";
import { BUBBLE_STYLES, MESSAGE_SIDE, ROLE_LABELS, parseTagIds } from "./constants";
import { ConversationHeader } from "./conversation-header";

/** Run a server action, reload the open conversation, then toast `message` (skipped when empty). */
export type RunAction = (action: () => Promise<unknown>, message: string, keepScroll?: boolean) => void;

interface Props {
  conversation: Conversation;
  messages: Message[];
  messagesEl: RefObject<HTMLDivElement | null>;
  memory: { text: string; setText: (value: string) => void; summary: string; inputRef: RefObject<HTMLTextAreaElement | null> };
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
        <summary className="cursor-pointer text-[13px] text-muted-foreground">🧠 Ghi nhớ về khách <span>{memory.summary}</span></summary>
        <p className="my-1.5 text-[13px] text-muted-foreground">Bot tự ghi SĐT, email, tên, địa chỉ khi khách nhắn và dùng ở mọi lượt sau. Mỗi dòng <code>Mục: nội dung</code>.</p>
        <Textarea ref={memory.inputRef} className="min-h-[70px]" value={memory.text} onChange={(e) => memory.setText(e.target.value)} placeholder={MEMORY_PLACEHOLDER} />
        <div className="mt-1.5"><Button size="sm" onClick={() => { memory.inputRef.current?.blur(); run(() => api.inbox.saveMemory(c.key, parseMemory(memory.text)), "Đã lưu ghi nhớ"); }}>Lưu ghi nhớ</Button></div>
      </details>
      <div ref={messagesEl} aria-live="polite" className="flex flex-1 flex-col overflow-auto p-[18px]">
        {messages.map((message, index) => {
          const prev = messages[index - 1], next = messages[index + 1];
          const sameDay = (a?: Message) => !!a && new Date(a.sent_at).toDateString() === new Date(message.sent_at).toDateString();
          const newDay = !sameDay(prev);
          const first = newDay || prev.role !== message.role;
          const last = !sameDay(next) || next.role !== message.role; // last bubble of a run carries the time and the corner
          const side = MESSAGE_SIDE[message.role];
          const label = ROLE_LABELS[message.role];
          return (
            <Fragment key={index}>
              {newDay && <div className="my-3 self-center rounded-full bg-muted px-3 py-0.5 text-[11px] text-muted-foreground">{formatDay(message.sent_at)}</div>}
              <div className={cn("flex max-w-[min(560px,85%)] items-end gap-2", first && !newDay && "mt-3", !first && "mt-0.5", side === "left" ? "self-start" : side === "right" ? "self-end" : "self-center")}>
                {side === "left" && (last ? <ConversationAvatar conversation={c} size="sm" /> : <span className="w-7 shrink-0" />)}
                <div className={cn("min-w-0", side === "right" && "text-right")}>
                  <div className={cn("inline-block whitespace-pre-wrap break-words rounded-[16px] px-3 py-2 text-left text-[14.5px]", BUBBLE_STYLES[message.role],
                    last && side === "left" && "rounded-bl-[4px]", last && side === "right" && "rounded-br-[4px]")}>{message.text}</div>
                  {last && <div className="mt-0.5 px-1 text-[11px] text-muted-foreground">{label ? label + " · " : ""}{formatShortTime(message.sent_at)}{message.source ? " · " + message.source : ""}</div>}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>
      <Composer conversationKey={c.key} templates={templates} onSent={onSent} />
    </div>
  );
}
