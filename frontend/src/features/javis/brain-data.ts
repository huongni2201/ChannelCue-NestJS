import type { PostContent } from "@shared/post-content";
import { useCallback, useEffect } from "react";
import { toast } from "@/shared/ui/toast";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

export interface Note { id: string; title: string; content: string; at?: string; forCustomers?: boolean }
export interface WriteRecord extends Partial<PostContent> { topic: string; text: string; at?: string; credits?: number; provider?: string; warning?: string }
interface Brain { chatNotes: { shared: number; total: number }; notes: Note[]; writes: WriteRecord[]; chatbot: { autoSuggest: boolean; persona: string }; model?: string }

export { dateTime as time } from "@/shared/lib/time";

/** GET /api/brain (notes, written posts, chatbot settings), reloadable. null until loaded. */
export function useBrain() {
  const load = useCallback((signal: AbortSignal) => get<Brain>("/api/brain", signal), []);
  const { data, reload, error } = useRemote(load);
  useEffect(() => { if (error) toast(error); }, [error]);
  return { brain: data ?? null, reload, error };
}

/** Run an async action, report errors as a toast. Returns whether it succeeded. */
export async function attempt(fn: () => Promise<unknown>) {
  try { await fn(); return true; } catch (e) { toast((e as Error).message); return false; }
}
