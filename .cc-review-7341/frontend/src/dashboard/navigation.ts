import { ALL_KEYS, dashboardKeyAtPath, dashboardPath, DEFAULT_KEY } from "@shared/nav";

function legacyKey() {
  if (!location.hash || (location.pathname !== "/" && location.pathname !== "/index.html")) return;
  try {
    const key = decodeURIComponent(location.hash.slice(1));
    if (ALL_KEYS.has(key)) return key;
  } catch {
    // Invalid escaped fragments are not dashboard routes.
  }
}

export const currentPageKey = () => legacyKey() ?? dashboardKeyAtPath(location.pathname) ?? DEFAULT_KEY;

export function normalizeDashboardUrl() {
  const key = legacyKey();
  if (key) history.replaceState(history.state, "", dashboardPath(key) + location.search);
}

export function navigateTo(key: string) {
  if (!ALL_KEYS.has(key)) return;
  const path = dashboardPath(key);
  if (path === location.pathname && !location.hash) return;
  history.pushState(null, "", path + location.search);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
