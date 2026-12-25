import { useCallback, useEffect } from "react";
import { toast } from "@/shared/ui/toast";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

export interface Note { id: string; title: string; content: string; at?: string; forCustomers?: boolean }
export interface WriteRecord { topic: string; text: string; at?: string; credits?: number; provider?: string }
export interface Brain { notes: Note[]; writes: WriteRecord[]; chatbot: { autoSuggest: boolean; persona: string }; model?: string }

export const time = (t?: string) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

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
