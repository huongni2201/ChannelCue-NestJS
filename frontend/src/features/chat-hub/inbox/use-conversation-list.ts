import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { api } from "../api";
import type { Conversation } from "../types";

const SEARCH_DEBOUNCE_MS = 250;

/** Server-side search over conversations; `reload` re-runs the current search. */
export function useConversationList() {
  const [search, setSearch] = useState("");
  const load = useCallback(async (signal: AbortSignal) => {
    await new Promise(resolve => setTimeout(resolve, SEARCH_DEBOUNCE_MS));
    signal.throwIfAborted();
    return api.inbox.list(search.trim(), signal);
  }, [search]);
  const { data: conversations = [], reload, error } = useRemote(load);
  return { conversations, search, setSearch, reload, error };
}
