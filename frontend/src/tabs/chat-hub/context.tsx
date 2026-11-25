// Chat Hub pages, shared by the Dashboard tabs and the staff page (admin.html). The backend stays the chat-hub app,
// reached through the /chat-hub proxy in src/embedded-apps.ts; both entries use the same session cookie ("phien").
import axios from "axios";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { createStore } from "@/lib/store";
import { beep } from "./beep";
import { configToDraft, draftToConfigPayload, type Draft, type DraftFlagKey, type DraftTextKey } from "./draft";
import type { AppStatus, CannedReply, Conversation, ConversationDetail, CustomerList, CustomerTag, LearningQueues, Staff, StaffStats } from "./types";

const http = axios.create({ baseURL: "/chat-hub", validateStatus: () => true });
/** The staff page may be served by chat-hub on its own port (no /chat-hub prefix); call before rendering. */
export const setApiBase = (base: string) => { http.defaults.baseURL = base; };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = await http.request({ url, method: body === undefined ? "GET" : "POST", data: body });
  if (res.status >= 400) throw new ApiError(res.data?.loi || "Lỗi " + res.status, res.status);
  return res.data as T;
}

export const api = {
  status: { get: () => request<AppStatus>("/api/status") },
  config: { save: (payload: unknown) => request<{ canhBao?: string }>("/api/config", payload) },
  inbox: {
    list: (search: string) => request<Conversation[]>("/api/inbox?search=" + encodeURIComponent(search)),
    messages: (key: string) => request<ConversationDetail>("/api/inbox/messages?key=" + encodeURIComponent(key)),
    send: (key: string, text: string) => request("/api/inbox/send", { key, text }),
    addNote: (key: string, text: string) => request("/api/inbox/note", { key, text }),
    assign: (key: string, staffId: string | null) => request("/api/inbox/assign", { key, staffId }),
    setHumanTakeover: (key: string, on: boolean) => request("/api/inbox/takeover", { key, enabled: on }),
    setResolved: (key: string, resolved: boolean) => request("/api/inbox/resolved", { key, resolved }),
    setTags: (key: string, tagIds: string[]) => request("/api/inbox/tags", { key, tags: tagIds }),
    saveMemory: (key: string, memory: Record<string, string>) => request("/api/inbox/memory", { key, memory }),
  },
  zalo: {
    requestQr: (account: string) => request(`/api/zalo/qr?account=${encodeURIComponent(account)}`, {}),
    disconnect: (account: string) => request(`/api/zalo/disconnect?account=${encodeURIComponent(account)}`, {}),
  },
  botTest: { ask: (text: string) => request<{ reply: string; sources: string[] }>("/api/bot-test", { text }) },
  learning: {
    list: () => request<LearningQueues>("/api/learning"),
    review: (entry: { id: string; question: string; answer: string }, action: "approve" | "discard") =>
      request("/api/learning/review", { id: entry.id, question: entry.question, answer: entry.answer, status: action === "approve" ? "duyet" : "xoa" }),
  },
  documents: {
    addText: (doc: { name?: string; text: string; url?: string }) => request("/api/documents", { name: doc.name, text: doc.text, url: doc.url }),
    uploadPdf: (file: File) => uploadRaw("/api/documents/pdf", file),
    uploadOffice: (file: File) => uploadRaw("/api/documents/office", file),
    remove: (name: string) => request("/api/documents/delete", { name }),
  },
  stats: { get: (days: string) => request<StaffStats>("/api/stats?days=" + days) },
  staff: {
    setAutoAssign: (on: boolean) => request("/api/staff", { action: "auto-assign", enabled: on }),
    setBotSilentWhenAssigned: (on: boolean) => request("/api/staff", { action: "bot-silent", enabled: on }),
    add: (name: string) => request("/api/staff", { action: "add", name }),
    remove: (id: string) => request("/api/staff", { action: "remove", id }),
  },
  tagsAndTemplates: { save: (payload: unknown) => request("/api/tags-templates", payload) },
  customers: {
    list: (filter: CustomerFilter) => request<CustomerList>("/api/customers?" + customerQuery(filter)),
    csvUrl: (filter: CustomerFilter) => (http.defaults.baseURL ?? "") + "/api/customers?csv=1&" + customerQuery(filter),
  },
};

export interface CustomerFilter { search: string; tagId: string; withPhone: boolean }
const customerQuery = ({ search, tagId, withPhone }: CustomerFilter) =>
  `search=${encodeURIComponent(search.trim())}&tag=${encodeURIComponent(tagId)}&withPhone=${withPhone ? 1 : ""}`;

/** PDF/Word/Excel are sent raw; the file name travels in the URL. */
async function uploadRaw(url: string, file: File) {
  const res = await http.post(url, file, { params: { name: file.name }, headers: { "Content-Type": file.type || "application/octet-stream" } });
  if (res.status >= 400) throw new ApiError(file.name + ": " + (res.data?.loi || res.status), res.status);
}

export const isChannelRunning = (status?: string) => status === "đang chạy";
export const isTemporaryTunnel = (baseUrl: string) => /trycloudflare\.com/.test(baseUrl);

// Channel status text from the server: running → green, mentions "lỗi" → red, anything else → grey.
export const ChannelStatusBadge = ({ status }: { status?: string }) =>
  <Badge variant={isChannelRunning(status) ? "ok" : /lỗi/.test(status ?? "") ? "error" : "default"}>{status}</Badge>;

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
