// State shared by every Kênh Chat page: channel status, the settings draft, the inbox tick/selection and the bell.
// Used by the Dashboard tabs and by the standalone page (admin.html); the HTTP calls live in ./api.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "@/components/ui/toast";
import { createStore } from "@/lib/store";
import { api, ApiError } from "./api";
import { beep } from "./beep";
import { configToDraft, draftToConfigPayload, type Draft, type DraftFlagKey, type DraftTextKey } from "./draft";
import type { AppStatus, CannedReply, CustomerTag, Staff } from "./types";

interface ChatHubValue {
  status: AppStatus;
  reloadStatus: (resetForm?: boolean) => Promise<AppStatus>;
  draft: Draft | null;
  setField: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  textField: (key: DraftTextKey) => { value: string; onChange: (event: { target: { value: string } }) => void };
  flagField: (key: DraftFlagKey) => { checked: boolean; onChange: (event: { target: { checked: boolean } }) => void };
  saveConfig: () => Promise<void>;
  setBotEnabled: (enabled: boolean) => Promise<void>;
  staff: Staff[];
  tags: CustomerTag[];
  templates: CannedReply[];
  /** Increments on every background refresh (only when the provider polls) so the inbox can reload itself. */
  tick: number;
  selectedConversation: string | null;
  selectConversation: (key: string | null) => void;
  /** Select a conversation and switch to the inbox tab. */
  openConversation: (key: string) => void;
  bell: { enabled: boolean; toggle: () => void };
}

// Module-level so the chosen chat survives switching tabs (the provider is remounted per tab).
const selected = createStore<string | null>(null);
const BELL_KEY = "kc-bell";
const REFRESH_MS = 5000;
const readBell = () => { try { return localStorage.getItem(BELL_KEY) === "1"; } catch { return false; } };

const Ctx = createContext<ChatHubValue | null>(null);
export const useApp = () => useContext(Ctx)!;

/** Loads /api/status once and keeps the settings draft; shows a login hint when the chat-hub session is missing. */
export function ChatHubProvider({ children, poll = false, onOpenInbox = () => { location.hash = "chat-hub"; } }: {
  children: ReactNode; poll?: boolean;
  /** Where "open conversation" goes (default: the Dashboard's inbox tab). */
  onOpenInbox?: () => void;
}) {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [tick, setTick] = useState(0);
  const [bellEnabled, setBellEnabled] = useState(readBell);
  const selectedConversation = selected.use();
  const previousUnread = useRef<number | null>(null);
  const bellRef = useRef(bellEnabled);
  bellRef.current = bellEnabled;

  const reloadStatus = useCallback(async (resetForm = false) => {
    const next = await api.status.get();
    setStatus(next);
    const unread = next.unreadTotal || 0;
    if (previousUnread.current !== null && unread > previousUnread.current && bellRef.current) beep();
    previousUnread.current = unread;
    if (resetForm) setDraft(configToDraft(next.config));
    return next;
  }, []);
  useEffect(() => { reloadStatus(true).catch((e) => setError(e)); }, [reloadStatus]);

  // Background refresh for the inbox: new messages and channel health. The settings draft is not overwritten.
  useEffect(() => {
    if (!poll) return;
    let busy = false;   // skip a tick while the previous request is still running
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      reloadStatus(false).then(() => setTick((n) => n + 1)).catch(() => {}).finally(() => { busy = false; });
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [poll, reloadStatus]);

  const setField = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => d && { ...d, [key]: value }), []);

  if (error) return (
    <div className="p-6 text-sm">{error.message}</div>
  );
  if (!status) return <div className="p-6 text-sm text-muted-foreground">Đang tải…</div>;

  const persistConfig = async (next: Draft, message: (warning?: string) => string) => {
    try {
      const r = await api.config.save(draftToConfigPayload(next, status.config));
      await reloadStatus(true);
      toast(message(r.canhBao));
    } catch (e) { toast((e as Error).message); }
  };

  const value: ChatHubValue = {
    status, reloadStatus, draft, setField,
    staff: status.staff || status.config?.staff || [],
    tags: status.tags || status.config?.tags || [],
    templates: status.templates || status.config?.templates || [],
    tick, selectedConversation, selectConversation: selected.set,
    openConversation: (key) => { selected.set(key); onOpenInbox(); },
    bell: {
      enabled: bellEnabled,
      toggle: () => { const next = !bellEnabled; setBellEnabled(next); try { localStorage.setItem(BELL_KEY, next ? "1" : "0"); } catch { /* storage blocked */ } if (next) beep(); },
    },
    textField: (key) => ({ value: draft?.[key] ?? "", onChange: (e) => setField(key, e.target.value) }),
    flagField: (key) => ({ checked: !!draft?.[key], onChange: (e) => setField(key, e.target.checked) }),
    saveConfig: async () => { if (draft) await persistConfig(draft, (warning) => (warning ? "Đã lưu — " + warning : "Đã lưu")); },
    setBotEnabled: async (enabled) => { if (draft) await persistConfig({ ...draft, enabled }, () => (enabled ? "Bot đã bật" : "Bot đã tắt — tin vẫn về hộp thư")); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
