import { useCallback, useEffect, useState } from "react";
import { AppProvider, useApp } from "./app-context";
import { postToLegacy } from "./components/legacy-frame";
import { openComposer } from "./lib/composer";
import { ErrorBoundary } from "./components/error-boundary";
import { PageHost } from "./components/shell/page-host";
import { AccountDialogsHost } from "./tabs/system/account-dialogs";
import { AddChannelHost } from "./tabs/planner/add-channel";
import { ComposerHost } from "./tabs/planner/composer";
import { Sidebar } from "./components/shell/sidebar";
import { Topbar } from "./components/shell/topbar";
import { Toaster } from "./components/ui/toast";
import { useBadges } from "./hooks/use-badges";
import { useCare } from "./hooks/use-care";
import { ALL_KEYS, DEFAULT_KEY } from "./nav";

const keyFromHash = () => {
  const key = decodeURIComponent(location.hash.slice(1));
  return ALL_KEYS.has(key) ? key : DEFAULT_KEY;
};

function Shell() {
  const { state, reload } = useApp();
  const care = useCare();
  const badges = useBadges(care.pending);
  const [activeKey, setActiveKey] = useState(keyFromHash);

  useEffect(() => {
    const onHash = () => setActiveKey(keyFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = useCallback((key: string) => { location.hash = key; }, []);

  return (
    <div className="grid min-h-screen md:h-screen md:grid-cols-[260px_1fr]">
      <Sidebar activeKey={activeKey} badges={badges} pending={care.pending} go={go} />
      <main className="flex min-h-0 min-w-0 flex-col">
        <Topbar
          activeKey={activeKey}
          badges={badges}
          care={care}
          queued={state?.bridge.queued ?? 0}
          go={go}
          onCompose={() => openComposer({})}
          onRefresh={() => { void reload(); void care.refresh(); postToLegacy({ type: "refresh" }); }}
        />
        <PageHost activeKey={activeKey} />
      </main>
      <ErrorBoundary><ComposerHost /></ErrorBoundary>
      <ErrorBoundary><AddChannelHost /></ErrorBoundary>
      <ErrorBoundary><AccountDialogsHost /></ErrorBoundary>
      <Toaster />
    </div>
  );
}

export const App = () => <AppProvider><Shell /></AppProvider>;
