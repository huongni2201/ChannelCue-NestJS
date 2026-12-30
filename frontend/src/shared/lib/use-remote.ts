import { useCallback, useEffect, useRef, useState } from "react";

type Snapshot<T> = { data?: T; error?: string; loading: boolean };
type Loader<T> = (signal: AbortSignal) => Promise<T>;

/** Keep the loader stable. A new loader means a different resource, never reuse its predecessor's data. */
/** `keepPrevious`: đổi bộ lọc của cùng một màn hình thì giữ dữ liệu cũ trong lúc tải, không gỡ cả trang. */
export function useRemote<T>(load: Loader<T>, interval?: number | ((data?: T) => number | undefined), { keepPrevious = false } = {}) {
  const active = useRef<Loader<T> | null>(null);
  const current = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot<T> & { load: Loader<T> }>({ load, loading: true });
  const visible: Snapshot<T> = snapshot.load === load ? snapshot : { data: keepPrevious ? snapshot.data : undefined, loading: true };
  const delay = typeof interval === "function" ? interval(visible.data) : interval;

  const run = useCallback(async (background: boolean, propagate = false) => {
    if (active.current !== load || (background && current.current)) {
      if (propagate) throw new Error("Yêu cầu đã được thay thế");
      return;
    }
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    if (!background) setSnapshot(prev => ({ load, data: keepPrevious || prev.load === load ? prev.data : undefined, loading: true }));
    try {
      const data = await load(signal);
      if (!signal.aborted) {
        // Lượt poll không đổi gì thì không render lại cả cây (trạng thái chung được tải mỗi vài giây).
        setSnapshot(prev => background && prev.load === load && !prev.loading && !prev.error && (prev.data === data || JSON.stringify(prev.data) === JSON.stringify(data)) ? prev : { load, data, loading: false });
        return data;
      }
      signal.throwIfAborted();
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : "Không tải được dữ liệu";
      if (!signal.aborted) setSnapshot(prev => ({ load, data: prev.data, error, loading: false }));
      if (propagate) throw cause;
    } finally {
      if (current.current === controller) current.current = null;
    }
  }, [load, keepPrevious]);

  const reload = useCallback(async () => { await run(false); }, [run]);
  const reloadValue = useCallback(() => run(false, true), [run]);
  useEffect(() => {
    active.current = load;
    void reload();
    return () => {
      active.current = null;
      current.current?.abort();
      current.current = null;
    };
  }, [load, reload]);
  useEffect(() => {
    if (!delay) return;
    const timer = setInterval(() => void run(true), delay);
    return () => clearInterval(timer);
  }, [delay, run]);

  // An acknowledged write supersedes any read started before it.
  const replace = useCallback((data: T) => {
    if (active.current !== load) return;
    current.current?.abort();
    current.current = null;
    setSnapshot({ load, data, loading: false });
  }, [load]);

  return { ...visible, reload, reloadValue, replace };
}
