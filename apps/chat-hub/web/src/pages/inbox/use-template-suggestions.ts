import { useMemo, useState } from "react";
import type { CannedReply } from "@/lib/types";

const MAX_SUGGESTIONS = 8;

/** Typing "/" in the reply box lists canned replies whose shortcut or text matches what follows. */
export function useTemplateSuggestions(text: string, templates: CannedReply[]) {
  const [highlighted, setHighlighted] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const suggestions = useMemo(() => {
    const match = /^\/(\S*)$/.exec(text);
    if (!match || dismissed) return [];
    const query = match[1].toLowerCase();
    return templates.filter((t) => t.shortcut.toLowerCase().includes(query) || t.text.toLowerCase().includes(query)).slice(0, MAX_SUGGESTIONS);
  }, [text, templates, dismissed]);

  const active = Math.min(highlighted, Math.max(0, suggestions.length - 1));
  return {
    suggestions, active,
    move: (delta: number) => setHighlighted((active + delta + suggestions.length) % suggestions.length),
    dismiss: () => setDismissed(true),
    /** Call when the text changes so suggestions start fresh. */
    reset: () => { setHighlighted(0); setDismissed(false); },
  };
}
