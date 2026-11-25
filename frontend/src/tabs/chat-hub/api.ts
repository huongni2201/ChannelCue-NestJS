// Kênh Chat API. The backend stays the chat-hub app, reached through the /chat-hub proxy in backend/src/embedded-apps.ts.
import { createHttp, ApiError } from "@/lib/http";
import type { AppStatus, Conversation, ConversationDetail, CustomerList, LearningQueues, StaffStats } from "./types";

export { ApiError };

const http = createHttp({ baseURL: "/chat-hub", errorField: "loi", fallbackError: (status) => "Lỗi " + status });
/** The staff page may be served by chat-hub on its own port (no /chat-hub prefix); call before rendering. */
export const setApiBase = (base: string) => http.setBaseURL(base);

/** PDF/Word/Excel are sent raw; the file name travels in the query string. */
async function uploadFile(url: string, file: File) {
  try { await http.upload(url, file, { params: { name: file.name } }); }
  catch (e) { throw new ApiError(file.name + ": " + (e as Error).message, (e as ApiError).status ?? 0); }
}

export const api = {
  status: { get: () => http.call<AppStatus>("/api/status") },
  config: { save: (payload: unknown) => http.call<{ canhBao?: string }>("/api/config", payload) },
  inbox: {
    list: (search: string) => http.call<Conversation[]>("/api/inbox?search=" + encodeURIComponent(search)),
    messages: (key: string) => http.call<ConversationDetail>("/api/inbox/messages?key=" + encodeURIComponent(key)),
    send: (key: string, text: string) => http.call("/api/inbox/send", { key, text }),
    addNote: (key: string, text: string) => http.call("/api/inbox/note", { key, text }),
    assign: (key: string, staffId: string | null) => http.call("/api/inbox/assign", { key, staffId }),
    setHumanTakeover: (key: string, on: boolean) => http.call("/api/inbox/takeover", { key, enabled: on }),
    setResolved: (key: string, resolved: boolean) => http.call("/api/inbox/resolved", { key, resolved }),
    setTags: (key: string, tagIds: string[]) => http.call("/api/inbox/tags", { key, tags: tagIds }),
    saveMemory: (key: string, memory: Record<string, string>) => http.call("/api/inbox/memory", { key, memory }),
  },
  zalo: {
    requestQr: (account: string) => http.call(`/api/zalo/qr?account=${encodeURIComponent(account)}`, {}),
    disconnect: (account: string) => http.call(`/api/zalo/disconnect?account=${encodeURIComponent(account)}`, {}),
  },
  botTest: { ask: (text: string) => http.call<{ reply: string; sources: string[] }>("/api/bot-test", { text }) },
  learning: {
    list: () => http.call<LearningQueues>("/api/learning"),
    review: (entry: { id: string; question: string; answer: string }, action: "approve" | "discard") =>
      http.call("/api/learning/review", { id: entry.id, question: entry.question, answer: entry.answer, status: action === "approve" ? "duyet" : "xoa" }),
  },
  documents: {
    addText: (doc: { name?: string; text: string; url?: string }) => http.call("/api/documents", { name: doc.name, text: doc.text, url: doc.url }),
    uploadPdf: (file: File) => uploadFile("/api/documents/pdf", file),
    uploadOffice: (file: File) => uploadFile("/api/documents/office", file),
    remove: (name: string) => http.call("/api/documents/delete", { name }),
  },
  stats: { get: (days: string) => http.call<StaffStats>("/api/stats?days=" + days) },
  staff: {
    setAutoAssign: (on: boolean) => http.call("/api/staff", { action: "auto-assign", enabled: on }),
    setBotSilentWhenAssigned: (on: boolean) => http.call("/api/staff", { action: "bot-silent", enabled: on }),
    add: (name: string) => http.call("/api/staff", { action: "add", name }),
    remove: (id: string) => http.call("/api/staff", { action: "remove", id }),
  },
  tagsAndTemplates: { save: (payload: unknown) => http.call("/api/tags-templates", payload) },
  customers: {
    list: (filter: CustomerFilter) => http.call<CustomerList>("/api/customers?" + customerQuery(filter)),
    csvUrl: (filter: CustomerFilter) => http.baseURL + "/api/customers?csv=1&" + customerQuery(filter),
  },
};

export interface CustomerFilter { search: string; tagId: string; withPhone: boolean }
const customerQuery = ({ search, tagId, withPhone }: CustomerFilter) =>
  `search=${encodeURIComponent(search.trim())}&tag=${encodeURIComponent(tagId)}&withPhone=${withPhone ? 1 : ""}`;
