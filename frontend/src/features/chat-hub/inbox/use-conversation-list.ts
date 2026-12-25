import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { api } from "../api";

const SEARCH_DEBOUNCE_MS = 250;

/** Server-side search over conversations; `reload` re-runs the current search. */
/** `filter` and `tag` are applied by the server so older chats are not lost behind the page limit. */
export function useConversationList(filter: string, tag: string) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(100);
  const load = useCallback(async (signal: AbortSignal) => {
    await new Promise(resolve => setTimeout(resolve, SEARCH_DEBOUNCE_MS));
    signal.throwIfAborted();
    return api.inbox.list(search.trim(), signal, limit, filter, tag);
  }, [search, limit, filter, tag]);
  const { data: conversations = [], reload, error, loading } = useRemote(load);
  const more = conversations.length >= limit && limit < 1000 ? () => setLimit((n) => n + 100) : undefined;
  return { conversations, search, setSearch, reload, error, loading, more };
}
