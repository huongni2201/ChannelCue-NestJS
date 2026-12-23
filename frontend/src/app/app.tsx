import { api } from "@/dashboard/api";
import { useEffect, useState } from "react";
import { AppProvider, useApp } from "../dashboard/app-context";
import { InboxProvider } from "../features/social-inbox/inbox-source";
import { openComposer } from "../features/planner/open-composer";
import { ErrorBoundary } from "../shared/ui/error-boundary";
import { PageHost } from "./routing/page-host";
import { AccountDialogsHost } from "../features/system/account-dialogs";
import { AddChannelHost } from "../features/planner/add-channel";
import { Sidebar } from "./layout/sidebar";
import { Topbar } from "./layout/topbar";
import { Toaster, toast } from "../shared/ui/toast";
import { refreshBadges } from "../dashboard/badge-events";
import { BadgeContext, useBadges } from "../dashboard/use-badges";
import { useCare } from "../dashboard/use-care";
import { currentPageKey, navigateTo, normalizeDashboardUrl } from "../dashboard/navigation";

function Shell() {
  const { state, reload } = useApp();
  const care = useCare();
  const badges = useBadges(care.pending);
  const [activeKey, setActiveKey] = useState(currentPageKey);

  useEffect(() => {
    const syncPage = () => {
      normalizeDashboardUrl();
      setActiveKey(currentPageKey());
    };
    syncPage();
    window.addEventListener("popstate", syncPage);
    window.addEventListener("hashchange", syncPage);
    return () => {
      window.removeEventListener("popstate", syncPage);
      window.removeEventListener("hashchange", syncPage);
    };
  }, []);

  return (
    <div className="grid min-h-dvh grid-rows-[auto_minmax(0,1fr)] grid-cols-[minmax(0,1fr)] md:h-screen md:grid-rows-1 md:grid-cols-[260px_minmax(0,1fr)]">
      <Sidebar activeKey={activeKey} badges={badges} pending={care.pending} go={navigateTo} />
      <main className="flex min-h-0 min-w-0 flex-col">
        <Topbar
          activeKey={activeKey}
          badges={badges}
          care={care}
          queued={state?.bridge.queued ?? 0}
          paused={!!state?.settings.automationPaused}
          onTogglePause={async () => {
            try { await api("PATCH", "/api/settings", { automationPaused: !state?.settings.automationPaused }); await reload(); }
            catch (e) { toast((e as Error).message); }
          }}
          go={navigateTo}
          onCompose={() => openComposer({})}
          onRefresh={() => { void reload(); refreshBadges(); }}
        />
        <BadgeContext.Provider value={badges}><PageHost activeKey={activeKey} /></BadgeContext.Provider>
      </main>
      <ErrorBoundary><AddChannelHost /></ErrorBoundary>
      <ErrorBoundary><AccountDialogsHost /></ErrorBoundary>
      <Toaster />
    </div>
  );
}

export const App = () => <AppProvider><InboxProvider><Shell /></InboxProvider></AppProvider>;
