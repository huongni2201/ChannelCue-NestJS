import { createContext, type ReactNode } from "react";
import { get } from "@/dashboard/api";
import { useDashboardSource } from "@/dashboard/use-dashboard-source";
import type { InboxData } from "@/features/social-inbox/model";

async function readInbox(signal: AbortSignal) {
  const data = await get<InboxData>("/api/inbox", signal);
  if (!Array.isArray(data?.items) || !Array.isArray(data.accounts)
    || !data.items.every(item => typeof item?.id === "string" && typeof item.accountId === "string")
    || !data.accounts.every(account => typeof account?.id === "string")) {
    throw new Error("Dữ liệu hộp thư không hợp lệ");
  }
  return data;
}

interface InboxSource {
  data?: InboxData;
  error?: string;
  reload: () => Promise<void>;
}

export const InboxContext = createContext<InboxSource>({ reload: async () => {} });

export function InboxProvider({ children }: { children: ReactNode }) {
  const source = useDashboardSource(readInbox);
  return <InboxContext.Provider value={source}>{children}</InboxContext.Provider>;
}
