import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./app-context";
import { openComposer } from "./lib/composer";
import { ErrorBoundary } from "./components/error-boundary";
import { PageHost } from "./components/shell/page-host";
import { AccountDialogsHost } from "./tabs/system/account-dialogs";
import { AddChannelHost } from "./tabs/planner/add-channel";
import { Sidebar } from "./components/shell/sidebar";
import { Topbar } from "./components/shell/topbar";
import { Toaster } from "./components/ui/toast";
import { useBadges } from "./hooks/use-badges";
import { useCare } from "./hooks/use-care";
import { currentPageKey, navigateTo, normalizeDashboardUrl } from "./lib/navigation";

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
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] md:h-screen md:grid-cols-[260px_minmax(0,1fr)]">
      <Sidebar activeKey={activeKey} badges={badges} pending={care.pending} go={navigateTo} />
      <main className="flex min-h-0 min-w-0 flex-col">
        <Topbar
          activeKey={activeKey}
          badges={badges}
          care={care}
          queued={state?.bridge.queued ?? 0}
          go={navigateTo}
          onCompose={() => openComposer({})}
          onRefresh={() => { void reload(); void care.refresh(); }}
        />
        <PageHost activeKey={activeKey} />
      </main>
      <ErrorBoundary><AddChannelHost /></ErrorBoundary>
      <ErrorBoundary><AccountDialogsHost /></ErrorBoundary>
      <Toaster />
    </div>
  );
}

export const App = () => <AppProvider><Shell /></AppProvider>;
