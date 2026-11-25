// Chat Hub pages rendered natively in the Dashboard. The backend stays the chat-hub app, reached through
// the /chat-hub proxy in src/embedded-apps.ts; it shares the session cookie ("phien") with its own admin page.
import axios from "axios";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { configToDraft, draftToConfigPayload, type Draft, type DraftFlagKey, type DraftTextKey } from "./draft";
import type { AppStatus } from "./types";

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
};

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
