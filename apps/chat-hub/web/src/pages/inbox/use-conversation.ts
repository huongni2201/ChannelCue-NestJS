import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { api } from "@/api/endpoints";
import { toast } from "@/components/ui/toast";
import type { Conversation, Message } from "@/lib/types";

const NEAR_BOTTOM_PX = 60;
const EMPTY_MEMORY_SUMMARY = "· chưa có";

interface Options {
  /** Called after a successful load so the sidebar list reflects the new unread/last-message state. */
  onLoaded: () => void;
  /** Called when the conversation cannot be loaded (deleted, no permission). */
  onUnavailable: () => void;
}

/** Loads one conversation: messages, the customer memory notes, and keeps the message list scrolled sensibly. */
export function useConversation({ onLoaded, onUnavailable }: Options) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [memoryText, setMemoryText] = useState("");
  const [memorySummary, setMemorySummary] = useState(EMPTY_MEMORY_SUMMARY);
  const memoryInput = useRef<HTMLTextAreaElement>(null);
  const memoryKey = useRef<string | null>(null);
  const messagesEl = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const load = useCallback(async (key: string, keepScroll = false) => {
    let data;
    try { data = await api.inbox.messages(key); }
    catch (e) { toast((e as Error).message); setConversation(null); onUnavailable(); return; }

    const lines = Object.entries(data.memory || {}).map(([field, value]) => `${field}: ${value}`);
    setMemorySummary(lines.length ? "· " + lines.slice(0, 3).join(" · ") : EMPTY_MEMORY_SUMMARY);
    // Do not overwrite what the user is typing in the memory box during background refreshes.
    if (document.activeElement !== memoryInput.current && (!keepScroll || memoryKey.current !== key)) { setMemoryText(lines.join("\n")); memoryKey.current = key; }
    if (!data.conversation) return;

    const list = messagesEl.current;
    stickToBottom.current = !keepScroll || !list || list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_BOTTOM_PX;
    setConversation(data.conversation);
    setMessages(data.messages);
    onLoaded();
  }, [onLoaded, onUnavailable]);

  const clear = useCallback(() => setConversation(null), []);

  useLayoutEffect(() => { if (stickToBottom.current && messagesEl.current) messagesEl.current.scrollTop = messagesEl.current.scrollHeight; }, [messages]);

  return { conversation, messages, memory: { text: memoryText, setText: setMemoryText, summary: memorySummary, inputRef: memoryInput }, messagesEl, load, clear };
}
