import { api, get } from "@/dashboard/api";
import type { postRequest } from "./post-request";

export type AdaptPlatform = "facebook" | "tiktok" | "reels" | "youtube";

export const postsApi = {
  save: (id: string | undefined, body: ReturnType<typeof postRequest>) => id
    ? api<unknown>("PATCH", "/api/posts/" + encodeURIComponent(id), body)
    : api<unknown>("POST", "/api/posts", body),
  retry: (id: string) => api<unknown>("POST", "/api/posts/" + encodeURIComponent(id) + "/publish", { onlyFailed: true }),
  approve: (id: string, body: ReturnType<typeof postRequest>) => api<unknown>("POST", "/api/posts/" + encodeURIComponent(id) + "/approve", body),
  remove: (id: string) => api<unknown>("DELETE", "/api/posts/" + encodeURIComponent(id)),
  adapt: (idea: string, platforms: AdaptPlatform[]) =>
    api<Partial<Record<AdaptPlatform, string>>>("POST", "/api/posts/adapt", { idea, platforms }),
  async bestTime(account: string, signal: AbortSignal) {
    const result = await get<{ hours: unknown; source: unknown }>(
      "/api/analytics/best-time?platform=facebook&account=" + encodeURIComponent(account), signal);
    const hours = Array.isArray(result?.hours)
      ? result.hours.filter((h): h is number => Number.isInteger(h) && h >= 0 && h <= 23) : [];
    return hours.length ? { hours, source: result.source === "data" ? "data" : "default" } : undefined;
  },
};
