// State shared by every Kênh Chat page: channel status, the settings draft, the inbox tick/selection and the bell.
// Used by the Dashboard tabs; the HTTP calls live in ./api.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { navigateTo } from "@/dashboard/navigation";
import { toast } from "@/shared/ui/toast";
import { createStore } from "@/shared/lib/store";
import { api } from "./api";
import { useRemote } from "@/shared/lib/use-remote";
import { beep } from "./beep";
import { badQuickReplyLines, configToDraft, draftChanges, type Draft, type DraftFlagKey, type DraftTextKey } from "./draft";
import type { AppStatus, CannedReply, CustomerTag, Staff } from "./types";

interface ChatHubValue {
  status: AppStatus;
  reloadStatus: (resetForm?: boolean) => Promise<AppStatus>;
  draft: Draft | null;
  setField: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  textField: (key: DraftTextKey) => { value: string; onChange: (event: { target: { value: string } }) => void };
  flagField: (key: DraftFlagKey) => { checked: boolean; onChange: (event: { target: { checked: boolean } }) => void };
  saveConfig: () => Promise<void>;
  savingConfig: boolean;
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
// Nháp cài đặt và bản gốc lúc nạp: sống qua đổi tab để chữ đang gõ không mất.
const settings = createStore<{ draft: Draft; base: Draft } | null>(null);
const fresh = (config: AppStatus["config"]) => ({ draft: configToDraft(config), base: configToDraft(config) });
const untouched = (form: { draft: Draft; base: Draft }) => JSON.stringify(form.draft) === JSON.stringify(form.base);
/** For pages outside the provider: pick a conversation before navigating to the inbox. */
export const selectChatConversation = selected.set;
const BELL_KEY = "kc-bell";
const REFRESH_MS = 5000;
const readBell = () => { try { return localStorage.getItem(BELL_KEY) === "1"; } catch { return false; } };

const Ctx = createContext<ChatHubValue | null>(null);
export const useApp = () => useContext(Ctx)!;

/** Loads /api/status once and keeps the settings draft; shows a login hint when the chat-hub session is missing. */
export function ChatHubProvider({ children, poll = false, onOpenInbox = () => navigateTo("chat-hub") }: {
  children: ReactNode; poll?: boolean;
  /** Where "open conversation" goes (default: the Dashboard's inbox tab). */
  onOpenInbox?: () => void;
}) {
  const { data: status, error, reload, reloadValue } = useRemote(api.status.get, poll ? REFRESH_MS : undefined);
  const form = settings.use();
  const draft = form?.draft ?? null;
  const saving = useRef(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [tick, setTick] = useState(0);
  const [bellEnabled, setBellEnabled] = useState(readBell);
  const selectedConversation = selected.use();
  const previousUnread = useRef<number | null>(null);
  const bellRef = useRef(bellEnabled);
  bellRef.current = bellEnabled;

  const reloadStatus = useCallback(async (resetForm = false) => {
    const next = await reloadValue();
    if (!next) throw new Error("Không tải được trạng thái Kênh Chat");
    if (resetForm) settings.set(fresh(next.config));
    return next;
  }, [reloadValue]);
  useEffect(() => {
    if (!status) return;
    const unread = status.unreadTotal || 0;
    if (previousUnread.current !== null && unread > previousUnread.current && bellRef.current) beep();
    previousUnread.current = unread;
    // Form chưa sửa thì đi theo máy chủ; đang sửa thì giữ nguyên chữ đang gõ.
    settings.set(current => (current && !untouched(current) ? current : fresh(status.config)));
    if (poll) setTick(n => n + 1);
  }, [status, poll]);

  const setField = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => settings.set((f) => f && { ...f, draft: { ...f.draft, [key]: value } }), []);

  if (error && !status) return (
    <div role="alert" className="p-6 text-sm">{error} <button onClick={reload}>Thử lại</button></div>
  );
  if (!status) return <div className="p-6 text-sm text-muted-foreground">Đang tải…</div>;

  const persistConfig = async (payload: Record<string, unknown>, resetForm: boolean, message: (warning?: string) => string) => {
    if (saving.current) return;
    saving.current = true;
    setSavingConfig(true);
    try {
      const r = await api.config.save(payload);
      await reloadStatus(resetForm);
      toast(message(r.canhBao));
    } catch (e) { toast((e as Error).message); }
    finally { saving.current = false; setSavingConfig(false); }
  };

  const value: ChatHubValue = {
    status, reloadStatus, draft, setField, savingConfig,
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
    saveConfig: async () => {
      if (!form) return;
      const bad = form.draft.quickReplies === form.base.quickReplies ? [] : badQuickReplyLines(form.draft.quickReplies);
      if (bad.length) return toast(`Chưa lưu. Dòng hỏi nhanh cần dạng "từ khoá => câu trả lời": ${bad[0]}`);
      await persistConfig(draftChanges(form.draft, form.base), true, (warning) => (warning ? "Đã lưu — " + warning : "Đã lưu"));
    },
    setBotEnabled: (enabled) => persistConfig({ enabled }, false, () => (enabled ? "Bot đã bật" : "Bot đã tắt — tin vẫn về hộp thư")),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
