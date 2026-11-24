// Every server call lives here. URLs and body field names are the backend's wire format;
// pages only see English function names, so a future wire rename touches this file alone.
import type {
  AppStatus, Conversation, ConversationDetail, CustomerList, DomainCheck, LearningQueues, StaffCredential, StaffStats,
} from "@/lib/types";
import type { ConfigPayload } from "@/lib/draft";
import { request, uploadRaw } from "./client";

const get = <T>(url: string) => request<T>(url);
const post = <T = unknown>(url: string, body: unknown = {}) => request<T>(url, { body });
const enc = encodeURIComponent;

export interface CustomerFilter { search: string; tagId: string; withPhone: boolean }
const customerQuery = ({ search, tagId, withPhone }: CustomerFilter) =>
  `search=${enc(search.trim())}&tag=${enc(tagId)}&withPhone=${withPhone ? 1 : ""}`;

export const api = {
  status: {
    get: () => get<AppStatus>("/api/status"),
  },
  auth: {
    login: (password: string) => request("/api/login", { body: { password }, ignoreUnauthorized: true }),
    logout: () => post("/api/logout"),
  },
  config: {
    save: (payload: ConfigPayload) => post<{ canhBao?: string }>("/api/config", payload),
  },
  inbox: {
    list: (search: string) => get<Conversation[]>("/api/inbox?search=" + enc(search)),
    messages: (key: string) => get<ConversationDetail>("/api/inbox/messages?key=" + enc(key)),
    send: (key: string, text: string) => post("/api/inbox/send", { key, text }),
    addNote: (key: string, text: string) => post("/api/inbox/note", { key, text }),
    assign: (key: string, staffId: string | null) => post("/api/inbox/assign", { key, staffId }),
    setHumanTakeover: (key: string, on: boolean) => post("/api/inbox/takeover", { key, enabled: on }),
    setResolved: (key: string, resolved: boolean) => post("/api/inbox/resolved", { key, resolved }),
    setTags: (key: string, tagIds: string[]) => post("/api/inbox/tags", { key, tags: tagIds }),
    saveMemory: (key: string, memory: Record<string, string>) => post("/api/inbox/memory", { key, memory }),
  },
  learning: {
    list: () => get<LearningQueues>("/api/learning"),
    review: (entry: { id: string; question: string; answer: string }, action: "approve" | "discard") =>
      post("/api/learning/review", { id: entry.id, question: entry.question, answer: entry.answer, status: action === "approve" ? "duyet" : "xoa" }),
  },
  zalo: {
    requestQr: (account: string) => post(`/api/zalo/qr?account=${account}`),
    disconnect: (account: string) => post(`/api/zalo/disconnect?account=${account}`),
  },
  customDomain: {
    check: () => get<DomainCheck>("/api/custom-domain"),
    set: (domain: string) => post("/api/custom-domain", { domain }),
  },
  botTest: {
    ask: (text: string) => post<{ reply: string; sources: string[] }>("/api/bot-test", { text }),
  },
  stats: {
    get: (days: string) => get<StaffStats>("/api/stats?days=" + days),
  },
  staff: {
    setAutoAssign: (on: boolean) => post("/api/staff", { action: "auto-assign", enabled: on }),
    setBotSilentWhenAssigned: (on: boolean) => post("/api/staff", { action: "bot-silent", enabled: on }),
    add: (name: string) => post<StaffCredential>("/api/staff", { action: "add", name }),
    resetPassword: (id: string) => post<StaffCredential>("/api/staff", { action: "reset-password", id }),
    remove: (id: string) => post("/api/staff", { action: "remove", id }),
  },
  documents: {
    addText: (doc: { name?: string; text: string; url?: string }) => post("/api/documents", { name: doc.name, text: doc.text, url: doc.url }),
    uploadPdf: (file: File) => uploadRaw("/api/documents/pdf", file.name, file),
    uploadOffice: (file: File) => uploadRaw("/api/documents/office", file.name, file),
    remove: (name: string) => post("/api/documents/delete", { name }),
  },
  tagsAndTemplates: {
    save: (payload: unknown) => post("/api/tags-templates", payload),
  },
  customers: {
    list: (filter: CustomerFilter) => get<CustomerList>("/api/customers?" + customerQuery(filter)),
    csvUrl: (filter: CustomerFilter) => "/api/customers?csv=1&" + customerQuery(filter),
  },
};
