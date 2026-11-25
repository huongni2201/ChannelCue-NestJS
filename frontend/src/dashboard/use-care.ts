import { useCallback, useEffect, useState } from "react";
import { api } from "@/dashboard/api";
import { REFRESH_EVENT, careChanged } from "@/dashboard/badge-events";
import type { CareMode } from "@/dashboard/types";

const POLL_MS = 30_000;

/** Care mode (who answers customers) and the count of drafts waiting for approval. */
export function useCare() {
  const [mode, setModeState] = useState<CareMode>("duyet");
  const [pending, setPending] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ mode: CareMode; pending: number }>("GET", "/api/cham-soc");
      setModeState(r.mode); setPending(r.pending);
    } catch { /* keep last values */ }
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, POLL_MS);
    window.addEventListener(REFRESH_EVENT, refresh);
    return () => { clearInterval(t); window.removeEventListener(REFRESH_EVENT, refresh); };
  }, [refresh]);

  /** Returns the server's label for the new mode; throws on API error. */
  const setMode = useCallback(async (next: CareMode) => {
    const r = await api<{ mode: CareMode; label: string }>("POST", "/api/cham-soc", { mode: next });
    setModeState(r.mode);
    careChanged();
    return r.label;
  }, []);

  return { mode, pending, setMode, refresh };
}
