import { createContext, useContext, useMemo } from "react";
import { InboxContext } from "@/features/social-inbox/inbox-source";
import { useApp } from "./app-context";
import { useDashboardSource } from "./use-dashboard-source";
import { readActivity, readMarketing } from "./queries";

export const BadgeContext = createContext<Record<string, number>>({});

export function useBadges(pending: number): Record<string, number> {
  const { state } = useApp();
  const activity = useDashboardSource(readActivity);
  const marketing = useDashboardSource(readMarketing);
  const { data } = useContext(InboxContext);
  const inbox = useMemo(() => {
    if (!data) return;
    const fresh = data.items.filter(item => item.status === "new");
    const comments = fresh.filter(item => item.kind === "comment").length;
    return { "inbox:comment": comments, "inbox:message": fresh.length - comments };
  }, [data]);
  return { ...activity.data, ...marketing.data, ...inbox, duyet: pending, jobs: state?.jobs.length ?? 0 };
}
