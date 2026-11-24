import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/endpoints";
import { setSessionExpiredHandler } from "@/api/client";
import type { AppContextValue } from "@/app-context";
import { toast } from "@/components/ui/toast";
import { beep } from "@/lib/beep";
import { configToDraft, draftToConfigPayload, type Draft } from "@/lib/draft";
import { readLocal, writeLocal } from "@/lib/storage";
import type { AppStatus } from "@/lib/types";
import { DEFAULT_PAGE_ID, isKnownPage, isStaff } from "@/pages/registry";

export type Phase = "loading" | "login" | "ready";

const PAGE_KEY = "kc-page";
const BELL_KEY = "kc-bell";
const REFRESH_MS = 5000;

/** `/admin?embed=<page>`: the Dashboard shows one page of this app in an iframe, without the menu. */
export const embeddedPage = (() => { const id = new URLSearchParams(location.search).get("embed"); return isKnownPage(id) ? id : null; })();

const savedPage = () => { if (embeddedPage) return embeddedPage; const id = readLocal(PAGE_KEY); return isKnownPage(id) ? id : DEFAULT_PAGE_ID; };

/** Owns session, status polling, the settings draft and navigation; exposes them as one context value. */
export function useAppController() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [activePage, setActivePage] = useState(savedPage);
  const [tick, setTick] = useState(0);
  const [selectedConversation, selectConversation] = useState<string | null>(null);
  const [bellEnabled, setBellEnabled] = useState(() => readLocal(BELL_KEY) === "1");
  const previousUnread = useRef<number | null>(null);
  const bellRef = useRef(bellEnabled);
  bellRef.current = bellEnabled;

  const reloadStatus = useCallback(async (resetForm = false) => {
    const next = await api.status.get();
    setStatus(next);
    const unread = next.unreadTotal || 0;
    document.title = (unread ? `(${unread}) ` : "") + "Kênh Chat";
    if (previousUnread.current !== null && unread > previousUnread.current && bellRef.current) beep();
    previousUnread.current = unread;
    if (resetForm && next.viewer?.vai !== "nv") setDraft(configToDraft(next.config));
    return next;
  }, []);

  const startSession = useCallback(async () => {
    const next = await reloadStatus(true);
    setPhase("ready");
    setActivePage(embeddedPage ?? (next.viewer?.vai === "nv" ? DEFAULT_PAGE_ID : savedPage()));
  }, [reloadStatus]);

  useEffect(() => {
    setSessionExpiredHandler(() => setPhase("login"));
    startSession().catch(() => setPhase("login"));
  }, [startSession]);

  // Background refresh: new messages and channel health. The settings draft is not overwritten.
  useEffect(() => {
    if (phase !== "ready") return;
    let busy = false;   // skip a tick while the previous request is still running
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      reloadStatus(false).then(() => setTick((n) => n + 1)).catch(() => {}).finally(() => { busy = false; });
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [phase, reloadStatus]);

  const goToPage = useCallback((id: string) => { setActivePage(id); if (!embeddedPage) writeLocal(PAGE_KEY, id); }, []);

  const setField = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => current && { ...current, [key]: value }), []);

  const persistConfig = async (nextDraft: Draft, successMessage: (warning?: string) => string) => {
    try {
      const result = await api.config.save(draftToConfigPayload(nextDraft, status?.config));
      await reloadStatus(true);
      toast(successMessage(result.canhBao));
    } catch (error) { toast((error as Error).message); }
  };

  const viewer = status?.viewer || { vai: "chu" as const };
  const ctx: AppContextValue | null = status && {
    status, viewer, tick, reloadStatus, draft, setField,
    staff: status.staff || status.config?.staff || [],
    tags: status.tags || status.config?.tags || [],
    templates: status.templates || status.config?.templates || [],
    textField: (key) => ({ value: draft?.[key] ?? "", onChange: (event) => setField(key, event.target.value) }),
    flagField: (key) => ({ checked: !!draft?.[key], onChange: (event) => setField(key, event.target.checked) }),
    saveConfig: async () => { if (draft) await persistConfig(draft, (warning) => (warning ? "Đã lưu — " + warning : "Đã lưu")); },
    setBotEnabled: async (enabled) => { if (draft) await persistConfig({ ...draft, enabled }, () => (enabled ? "Bot đã bật" : "Bot đã tắt — tin vẫn về hộp thư")); },
    selectedConversation, selectConversation,
    openConversation: (key) => { selectConversation(key); goToPage("inbox"); },
    bell: {
      enabled: bellEnabled,
      toggle: () => { const next = !bellEnabled; setBellEnabled(next); writeLocal(BELL_KEY, next ? "1" : "0"); if (next) beep(); },
    },
  };

  return { phase, ctx, activePage, goToPage, startSession, isStaff: isStaff(viewer) };
}
