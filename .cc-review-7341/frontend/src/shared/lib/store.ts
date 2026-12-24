import { useSyncExternalStore } from "react";

/** Tiny module-level store: state that must outlive a tab being unmounted (chat log, picked images…). */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === "function" ? (next as (p: T) => T)(value) : next;
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => value),
  };
}
