import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/endpoints";
import type { Conversation } from "@/lib/types";

const SEARCH_DEBOUNCE_MS = 250;

/** Server-side search over conversations; `reload` re-runs the current search. */
export function useConversationList() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [search, setSearch] = useState("");
  const searchRef = useRef(search);
  searchRef.current = search;

  const reload = useCallback(async () => {
    try { setConversations(await api.inbox.list(searchRef.current.trim())); } catch { /* keep the previous list */ }
  }, []);

  useEffect(() => { const timer = setTimeout(reload, SEARCH_DEBOUNCE_MS); return () => clearTimeout(timer); }, [search, reload]);

  return { conversations, search, setSearch, reload };
}
