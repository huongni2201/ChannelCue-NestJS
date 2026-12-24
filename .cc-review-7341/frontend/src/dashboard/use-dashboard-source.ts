import { useEffect } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { REFRESH_EVENT } from "./badge-events";

export function useDashboardSource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const source = useRemote(load, 30_000);
  const { reload } = source;
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener(REFRESH_EVENT, refresh);
    return () => window.removeEventListener(REFRESH_EVENT, refresh);
  }, [reload]);
  return source;
}
