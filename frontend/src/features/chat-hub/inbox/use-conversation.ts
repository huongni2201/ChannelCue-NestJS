import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { toast } from "@/shared/ui/toast";
import type { Conversation, Message } from "../types";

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
  const [memoryText, showMemoryText] = useState("");
  // Text in the box vs. text last loaded: an untouched box follows background refreshes.
  const memoryState = useRef({ text: "", loaded: "", known: [] as string[] });
  const setMemoryText = useCallback((text: string) => { memoryState.current.text = text; showMemoryText(text); }, []);
  const [memorySummary, setMemorySummary] = useState(EMPTY_MEMORY_SUMMARY);
  const memoryInput = useRef<HTMLTextAreaElement>(null);
  const memoryKey = useRef<string | null>(null);
  const messagesEl = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const load = useCallback(async (key: string, keepScroll = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    let data;
    try { data = await api.inbox.messages(key, controller.signal); }
    catch (e) { if (controller.signal.aborted) return; toast((e as Error).message); setConversation(null); onUnavailable(); return; }

    if (controller.signal.aborted) return;
    const lines = Object.entries(data.memory || {}).map(([field, value]) => `${field}: ${value}`);
    setMemorySummary(lines.length ? "· " + lines.slice(0, 3).join(" · ") : EMPTY_MEMORY_SUMMARY);
    // Do not overwrite what the user is typing in the memory box during background refreshes.
    const box = memoryState.current;
    if (memoryKey.current !== key || (box.text === box.loaded && document.activeElement !== memoryInput.current)) {
      box.loaded = lines.join("\n"); box.known = Object.keys(data.memory || {});
      setMemoryText(box.loaded); memoryKey.current = key;
    }
    if (!data.conversation) return;

    const list = messagesEl.current;
    stickToBottom.current = !keepScroll || !list || list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_BOTTOM_PX;
    setConversation(data.conversation);
    setMessages(data.messages);
    // Only a conversation someone can actually see counts as read.
    if (data.conversation.unread_count && document.visibilityState === "visible") await api.inbox.markRead(key).catch(() => {});
    onLoaded();
  }, [onLoaded, onUnavailable, setMemoryText]);

  const clear = useCallback(() => { request.current?.abort(); setConversation(null); }, []);

  useLayoutEffect(() => { if (stickToBottom.current && messagesEl.current) messagesEl.current.scrollTop = messagesEl.current.scrollHeight; }, [messages]);

  return { conversation, messages, memory: { text: memoryText, setText: setMemoryText, summary: memorySummary, inputRef: memoryInput,
    known: () => memoryState.current.known,
    markSaved: () => { memoryState.current.loaded = memoryState.current.text; } }, messagesEl, load, clear };
}
