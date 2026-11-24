import { AppContext } from "./app-context";
import { Toaster } from "./components/ui/toast";
import { Menu } from "./components/menu";
import { embeddedPage, useAppController } from "./hooks/use-app-controller";
import { cn } from "./lib/utils";
import { LoginPage } from "./pages/login";
import { pagesFor } from "./pages/registry";

export function App() {
  const { phase, ctx, activePage, goToPage, startSession } = useAppController();

  if (phase === "loading") return null;
  if (phase === "login" || !ctx) return <><LoginPage onSuccess={() => startSession().catch(() => {})} /><Toaster /></>;

  return (
    <AppContext.Provider value={ctx}>
      <div className={cn("grid h-screen", embeddedPage ? "grid-rows-1" : "grid-rows-[1fr_auto] md:grid-cols-[220px_1fr] md:grid-rows-1")}>
        {!embeddedPage && <Menu activePage={activePage} onNavigate={goToPage} />}
        <main className="overflow-auto">
          {ctx.status.apiError && <p role="alert" className="mx-6 mt-3.5 rounded-xl border border-destructive-border bg-destructive-soft px-3.5 py-3 text-destructive">⚠ {ctx.status.apiError}</p>}
          {pagesFor(ctx.viewer).map(({ id, keepMounted, component: Page }) => {
            const active = id === activePage;
            if (keepMounted) return <div key={id} className={cn(!active && "hidden")}><Page /></div>;
            return active ? <Page key={id} /> : null;
          })}
        </main>
      </div>
      <Toaster />
    </AppContext.Provider>
  );
}
