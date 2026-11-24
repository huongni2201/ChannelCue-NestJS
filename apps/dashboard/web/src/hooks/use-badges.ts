import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/app-context";

const POLL_MS = 30_000;
const REFRESH_EVENT = "cc:refresh-badges";

/** Ask the sidebar to re-read its badge counts now (instead of waiting for the next poll). */
export const refreshBadges = () => window.dispatchEvent(new Event(REFRESH_EVENT));

/** Badge numbers by page key, from the same sources the old sidebar used. `pending` = drafts awaiting approval. */
export function useBadges(pending: number): Record<string, number> {
  const { state } = useApp();
  const [remote, setRemote] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const [orch, mk, inbox] = await Promise.allSettled([
        api<{ live?: number }>("GET", "/api/orchestrator/badges"),
        api<Record<string, number>>("GET", "/api/mk/badges"),
        api<{ items: { status: string; kind: string }[] }>("GET", "/api/inbox"),
      ]);
      if (!alive) return;
      const next: Record<string, number> = {};
      if (orch.status === "fulfilled") next.orchestrator = Number(orch.value.live) || 0;
      if (mk.status === "fulfilled") for (const [k, n] of Object.entries(mk.value)) next[`mk-${k}`] = n;
      if (inbox.status === "fulfilled") {
        const fresh = inbox.value.items.filter((it) => it.status === "new");
        next["inbox:comment"] = fresh.filter((it) => it.kind === "comment").length;
        next["inbox:message"] = fresh.length - next["inbox:comment"];
      }
      setRemote(next);
    };
    void tick();
    const timer = setInterval(tick, POLL_MS);
    window.addEventListener(REFRESH_EVENT, tick); // pages call refreshBadges() after they change a count
    return () => { alive = false; clearInterval(timer); window.removeEventListener(REFRESH_EVENT, tick); };
  }, []);

  return { ...remote, duyet: pending, jobs: state?.jobs.length ?? 0 };
}
