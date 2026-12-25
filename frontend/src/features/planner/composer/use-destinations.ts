import { useCallback, useRef } from "react";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

export interface Dest { id: string; name: string; picture?: string }
interface Destinations { profile?: Dest; pages: Dest[]; groups: Dest[]; instagram: Dest[]; errors?: string[] }

const cache = new Map<string, Destinations>();

export function useDestinations(accountId: string) {
  // Only an explicit refresh may request a live Facebook scan.
  const scan = useRef(false);
  const load = useCallback(async (signal: AbortSignal) => {
    if (!accountId) return null;
    const fresh = scan.current;
    scan.current = false;
    const cached = cache.get(accountId);
    if (cached && !fresh) return cached;
    const url = "/api/accounts/" + encodeURIComponent(accountId) + "/destinations";
    const raw = await get<Destinations>(url + (fresh ? "" : "?cached=1"), signal, fresh ? 0 : undefined);
    const data = { ...raw, pages: raw.pages ?? [], groups: raw.groups ?? [], instagram: raw.instagram ?? [] };
    if (![data.pages, data.groups, data.instagram].every(Array.isArray)) throw new Error("Danh sách nơi đăng không hợp lệ");
    if (!signal.aborted) cache.set(accountId, data);
    return data;
  }, [accountId]);

  const { data, loading, error, reload } = useRemote(load);
  return {
    data, error, loading,
    reload: () => {
      scan.current = true;
      void reload();
    },
  };
}
