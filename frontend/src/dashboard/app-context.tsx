import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/dashboard/api";
import type { AppState, Packs } from "@/dashboard/types";

const POLL_MS = 4000;

interface AppCtx {
  /** null until the first successful load. */
  state: AppState | null;
  packs: Packs;
  /** Last load error; null when the server answered. */
  error: string | null;
  reload: () => Promise<void>;
}
const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside <AppProvider>");
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [packs, setPacks] = useState<Packs>({});
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [st, ops] = await Promise.all([api<AppState>("GET", "/api/state"), api<Packs>("GET", "/api/ops")]);
      setState(st); setPacks(ops); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    void reload();
    let busy = false;   // a slow server must not pile up overlapping polls
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { setState(await api<AppState>("GET", "/api/state")); setError(null); } catch (e) { setError((e as Error).message); } finally { busy = false; }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const value = useMemo(() => ({ state, packs, error, reload }), [state, packs, error, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
