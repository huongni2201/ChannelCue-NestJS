// Chat Hub pages rendered natively in the Dashboard. The backend stays the chat-hub app, reached through
// the /chat-hub proxy in src/embedded-apps.ts; it shares the session cookie ("phien") with its own admin page.
import axios from "axios";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { configToDraft, draftToConfigPayload, type Draft, type DraftFlagKey, type DraftTextKey } from "./draft";
import type { AppStatus, CannedReply, CustomerList, CustomerTag, LearningQueues, Staff, StaffCredential, StaffStats } from "./types";

const http = axios.create({ baseURL: "/chat-hub", validateStatus: () => true });

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = await http.request({ url, method: body === undefined ? "GET" : "POST", data: body });
  if (res.status === 401) throw new ApiError("Chưa đăng nhập Kênh Chat.", 401);
  if (res.status >= 400) throw new ApiError(res.data?.loi || "Lỗi " + res.status, res.status);
  return res.data as T;
}

export const api = {
  status: { get: () => request<AppStatus>("/api/status") },
  config: { save: (payload: unknown) => request<{ canhBao?: string }>("/api/config", payload) },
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
    add: (name: string) => request<StaffCredential>("/api/staff", { action: "add", name }),
    resetPassword: (id: string) => request<StaffCredential>("/api/staff", { action: "reset-password", id }),
    remove: (id: string) => request("/api/staff", { action: "remove", id }),
  },
  tagsAndTemplates: { save: (payload: unknown) => request("/api/tags-templates", payload) },
  customers: {
    list: (filter: CustomerFilter) => request<CustomerList>("/api/customers?" + customerQuery(filter)),
    csvUrl: (filter: CustomerFilter) => "/chat-hub/api/customers?csv=1&" + customerQuery(filter),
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
  staff: Staff[];
  tags: CustomerTag[];
  templates: CannedReply[];
  /** The inbox is still the embedded chat-hub page, so this only opens that tab (no preselection yet). */
  openConversation: (key: string) => void;
}

const Ctx = createContext<ChatHubValue | null>(null);
export const useApp = () => useContext(Ctx)!;

/** Loads /api/status once and keeps the settings draft; shows a login hint when the chat-hub session is missing. */
export function ChatHubProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const reloadStatus = useCallback(async (resetForm = false) => {
    const next = await api.status.get();
    setStatus(next);
    if (resetForm && next.viewer?.vai !== "nv") setDraft(configToDraft(next.config));
    return next;
  }, []);
  useEffect(() => { reloadStatus(true).catch((e) => setError(e)); }, [reloadStatus]);

  const setField = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => d && { ...d, [key]: value }), []);

  if (error) return (
    <div className="p-6 text-sm">
      {error.status === 401
        ? <>Cần đăng nhập Kênh Chat. <a className="text-primary underline" href="/chat-hub/admin" target="_blank" rel="noreferrer">Mở trang đăng nhập</a>, rồi tải lại tab này.</>
        : error.message}
    </div>
  );
  if (!status) return <div className="p-6 text-sm text-muted-foreground">Đang tải…</div>;

  const value: ChatHubValue = {
    status, reloadStatus, draft, setField,
    staff: status.staff || status.config?.staff || [],
    tags: status.tags || status.config?.tags || [],
    templates: status.templates || status.config?.templates || [],
    openConversation: () => { location.hash = "chat-hub"; },
    textField: (key) => ({ value: draft?.[key] ?? "", onChange: (e) => setField(key, e.target.value) }),
    flagField: (key) => ({ checked: !!draft?.[key], onChange: (e) => setField(key, e.target.checked) }),
    saveConfig: async () => {
      if (!draft) return;
      try {
        const r = await api.config.save(draftToConfigPayload(draft, status.config));
        await reloadStatus(true);
        toast(r.canhBao ? "Đã lưu — " + r.canhBao : "Đã lưu");
      } catch (e) { toast((e as Error).message); }
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
