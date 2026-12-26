import { useCallback, useRef } from "react";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

export interface Dest { id: string; name: string; picture?: string }
interface Destinations { profile?: Dest; pages: Dest[]; groups: Dest[]; instagram: Dest[]; errors?: string[] }

const cache = new Map<string, Destinations>();

/** `actAs` = ID Page: `groups` là nhóm Page đó đã tham gia; hồ sơ và danh sách Page vẫn của tài khoản. */
export function useDestinations(accountId: string, actAs = "") {
  // Only an explicit refresh may request a live Facebook scan.
  const scan = useRef(false);
  const load = useCallback(async (signal: AbortSignal) => {
    if (!accountId) return null;
    const fresh = scan.current;
    scan.current = false;
    const key = `${accountId}:${actAs}`;
    const cached = cache.get(key);
    if (cached && !fresh) return cached;
    const base = "/api/accounts/" + encodeURIComponent(accountId);
    const live = fresh && !actAs; // đang đứng ở Page thì chỉ quét lại nhóm của Page
    const raw = await get<Destinations>(base + "/destinations" + (live ? "" : "?cached=1"), signal, live ? 0 : undefined);
    if (actAs) {
      const page = await get<{ groups?: Dest[]; error?: string }>(`${base}/groups?actAs=${encodeURIComponent(actAs)}${fresh ? "" : "&cached=1"}`, signal, fresh ? 0 : undefined);
      raw.groups = page.groups ?? [];
      raw.errors = page.error ? [page.error] : [];
    }
    const data = { ...raw, pages: raw.pages ?? [], groups: raw.groups ?? [], instagram: raw.instagram ?? [] };
    if (![data.pages, data.groups, data.instagram].every(Array.isArray)) throw new Error("Danh sách nơi đăng không hợp lệ");
    if (!signal.aborted) cache.set(key, data);
    return data;
  }, [accountId, actAs]);

  const { data, loading, error, reload } = useRemote(load);
  return {
    data, error, loading,
    reload: () => {
      scan.current = true;
      void reload();
    },
  };
}
