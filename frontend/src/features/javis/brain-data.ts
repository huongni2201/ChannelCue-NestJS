import { useCallback, useEffect, useState } from "react";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";

export interface Note { id: string; title: string; content: string; at?: string }
export interface Skill { id: string; name: string; desc?: string; prompt: string; builtin?: boolean }
export interface WriteRecord { skill: string; topic: string; text: string; at?: string; credits?: number; provider?: string }
export interface Brain { notes: Note[]; skills: Skill[]; writes: WriteRecord[]; chatbot: { autoSuggest: boolean; persona: string }; model?: string }

export const time = (t?: string) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

/** GET /api/brain (notes, skills, written posts, chatbot settings), reloadable. null until loaded. */
export function useBrain() {
  const [brain, setBrain] = useState<Brain | null>(null);
  const reload = useCallback(async () => { setBrain(await api<Brain>("GET", "/api/brain")); }, []);
  useEffect(() => { reload().catch((e) => toast(e.message)); }, [reload]);
  return { brain, reload };
}

/** Run an async action, report errors as a toast. Returns whether it succeeded. */
export async function attempt(fn: () => Promise<unknown>) {
  try { await fn(); return true; } catch (e) { toast((e as Error).message); return false; }
}
