import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { ChatHubProvider, useApp } from "@/tabs/chat-hub/context";
import { Menu } from "./menu";
import { DEFAULT_PAGE_ID, PAGES, isKnownPage } from "./pages";

const PAGE_KEY = "kc-page";
const read = () => { try { return localStorage.getItem(PAGE_KEY); } catch { return null; } };
const write = (id: string) => { try { localStorage.setItem(PAGE_KEY, id); } catch { /* storage blocked */ } };

function Shell({ goToPage, activePage }: { goToPage: (id: string) => void; activePage: string }) {
  const { status } = useApp();
  useEffect(() => { document.title = (status.unreadTotal ? `(${status.unreadTotal}) ` : "") + "Kênh Chat"; }, [status.unreadTotal]);

  return (
    <div className="grid h-screen grid-rows-[1fr_auto] md:grid-cols-[220px_1fr] md:grid-rows-1">
      <Menu activePage={activePage} onNavigate={goToPage} />
      <main className="overflow-auto">
        {status.apiError && <p role="alert" className="mx-6 mt-3.5 rounded-xl border border-destructive-border bg-destructive-soft px-3.5 py-3 text-destructive">⚠ {status.apiError}</p>}
        {PAGES.map(({ id, keepMounted, component: Page }) => {
          const active = id === activePage;
          if (keepMounted) return <div key={id} className={cn(!active && "hidden")}><Page /></div>;
          return active ? <Page key={id} /> : null;
        })}
      </main>
    </div>
  );
}

export function App() {
  const [activePage, setActivePage] = useState(() => { const id = read(); return isKnownPage(id) ? id : DEFAULT_PAGE_ID; });
  const goToPage = (id: string) => { setActivePage(id); write(id); };
  return (
    <>
      <ChatHubProvider poll onOpenInbox={() => goToPage("inbox")}>
        <Shell activePage={activePage} goToPage={goToPage} />
      </ChatHubProvider>
      <Toaster />
    </>
  );
}
