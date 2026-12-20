import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { readDashboard, readPacks } from "./queries";
import type { AppState, Packs } from "./types";

const EMPTY_PACKS: Packs = {};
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
  const { data: state = null, error: stateError, reload: reloadState } = useRemote(readDashboard, POLL_MS);
  const { data: packs = EMPTY_PACKS, error: packsError, reload: reloadPacks } = useRemote(readPacks);
  const error = stateError ?? null;
  const reload = useCallback(async () => {
    await Promise.all([reloadState(), reloadPacks()]);
  }, [reloadState, reloadPacks]);

  const value = useMemo(() => ({ state, packs, error, reload }), [state, packs, error, reload]);
  return <Ctx.Provider value={value}>
    {packsError && <div role="alert" className="flex items-center justify-center gap-3 bg-warning-soft p-2 text-sm">
      Không tải được danh sách tính năng.
      <button className="font-medium underline" onClick={() => void reloadPacks()}>Thử lại</button>
    </div>}
    {children}
  </Ctx.Provider>;
}
