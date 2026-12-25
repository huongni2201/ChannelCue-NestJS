// Kênh Chat API. The backend stays the chat-hub app, served under /chat-hub by backend/modules/chat-hub.
import { createHttp, ApiError } from "@/shared/lib/http";
import type { BusinessProfile, AppStatus, BotReport, Conversation, ConversationDetail, CustomerList, LearningQueues, StaffStats, AiStaffSetting, PostSchedule } from "./types";

export { ApiError };

const http = createHttp({ baseURL: "/chat-hub", fallbackError: (status) => "Lỗi " + status });

/** PDF/Word/Excel are sent raw; the file name travels in the query string. */
/** `replaced`: đã có tài liệu cùng tên và nội dung cũ vừa bị thay. */
export type SavedDocument = { name: string; replaced?: boolean };

async function uploadFile(url: string, file: File) {
  try { return await http.upload<SavedDocument>(url, file, { params: { name: file.name } }); }
  catch (e) { throw new ApiError(file.name + ": " + (e as Error).message, (e as ApiError).status ?? 0); }
}

export const api = {
  status: { get: (signal?: AbortSignal) => http.get<AppStatus>("/api/status", signal) },
  config: { save: (payload: unknown) => http.call<{ warning?: string }>("/api/config", payload) },
  inbox: {
    list: (search: string, signal?: AbortSignal, limit = 100, filter = "", tag = "") =>
      http.get<Conversation[]>(`/api/inbox?limit=${limit}&filter=${filter}&tag=${encodeURIComponent(tag)}&search=` + encodeURIComponent(search), signal),
    messages: (key: string, signal?: AbortSignal) => http.get<ConversationDetail>("/api/inbox/messages?key=" + encodeURIComponent(key), signal),
    send: (key: string, text: string) => http.call("/api/inbox/send", { key, text }),
    addNote: (key: string, text: string) => http.call("/api/inbox/note", { key, text }),
    assign: (key: string, staffId: string | null) => http.call("/api/inbox/assign", { key, staffId }),
    setHumanTakeover: (key: string, on: boolean) => http.call("/api/inbox/takeover", { key, enabled: on }),
    setResolved: (key: string, resolved: boolean) => http.call("/api/inbox/resolved", { key, resolved }),
    setTags: (key: string, tagIds: string[]) => http.call("/api/inbox/tags", { key, tags: tagIds }),
    saveMemory: (key: string, memory: Record<string, string>, known: string[]) => http.call("/api/inbox/memory", { key, memory, known }),
    markRead: (key: string) => http.call("/api/inbox/read", { key }),
  },
  zalo: {
    requestQr: (account: string) => http.call(`/api/zalo/qr?account=${encodeURIComponent(account)}`, {}),
    disconnect: (account: string) => http.call(`/api/zalo/disconnect?account=${encodeURIComponent(account)}`, {}),
  },
  postSheet: { script: (signal?: AbortSignal) => http.get<{ script: string; temporary: boolean }>("/api/post-sheet/script", signal) },
  backgroundAi: {
    staff: (signal?: AbortSignal) => http.get<{ staff: AiStaffSetting[] }>("/api/ai-staff", signal).then((r) => r.staff),
    saveStaff: ({ id, task, model }: Omit<AiStaffSetting, "name">) => http.call("/api/ai-staff", { id, task, model }),
    saveSchedule: (schedule: PostSchedule) => http.call("/api/post-channels", { autoSchedule: schedule }),
    saveChannelPrompt: (code: string, prompt: string) => http.call("/api/post-channels", { code, prompt }),
  },
  botTest: { ask: (text: string) => http.call<{ reply: string | null; sources: string[]; reason: string; passages: { source: string; text: string }[] }>("/api/bot-test", { text }) },
  learning: {
    list: (signal?: AbortSignal) => http.get<LearningQueues>("/api/learning", signal),
    review: (entry: { id: string; question: string; answer: string }, action: "approve" | "discard") =>
      http.call("/api/learning/review", { id: entry.id, question: entry.question, answer: entry.answer, status: action === "approve" ? "approved" : "deleted" }),
  },
  documents: {
    addText: (doc: { name?: string; text: string; url?: string }) => http.call<SavedDocument>("/api/documents", { name: doc.name, text: doc.text, url: doc.url }),
    uploadPdf: (file: File) => uploadFile("/api/documents/pdf", file),
    uploadOffice: (file: File) => uploadFile("/api/documents/office", file),
    remove: (name: string) => http.call("/api/documents/delete", { name }),
  },
  sheets: {
    health: (signal?: AbortSignal) => http.get<{ sheets: SheetLink[]; standaloneSheets?: SheetState[] }>("/api/erp/count", signal),
    forget: (key: string) => http.call("/api/erp/sheet", { untrackKey: key }),
    preview: ({ link, kind }: SheetLink) => http.call<SheetPreview>("/api/erp/sheet", { link, kind, preview: true }),
    add: ({ link, kind }: SheetLink, confirmDelete: boolean) => http.call<{ count: number; missingPrices?: number }>("/api/erp/sheet", { link, kind, allowMassDelete: confirmDelete }),
    remove: ({ link, kind }: SheetLink) => http.call("/api/erp/sheet", { link, kind, remove: true }),
    script: (kind: SheetLink["kind"]) => http.get<{ script: string; temporary: boolean }>("/api/erp/sheet-script?kind=" + kind),
  },
  stats: { get: (days: string, signal?: AbortSignal) => http.get<StaffStats>("/api/stats?days=" + days, signal) },
  reports: { bot: (days: string, signal?: AbortSignal) => http.get<BotReport>("/api/reports/bot?days=" + days, signal) },
  staff: {
    setAutoAssign: (on: boolean) => http.call("/api/staff", { action: "auto-assign", enabled: on }),
    setBotSilentWhenAssigned: (on: boolean) => http.call("/api/staff", { action: "bot-silent", enabled: on }),
    add: (name: string) => http.call("/api/staff", { action: "add", name }),
    remove: (id: string) => http.call("/api/staff", { action: "remove", id }),
  },
  tagsAndTemplates: { save: (payload: unknown) => http.call("/api/tags-templates", payload) },
  businessProfile: {
    save: (payload: BusinessProfile) => http.call("/api/business-profile", payload),
    remove: () => http.call("/api/business-profile", { remove: true }),
  },
  customers: {
    saveCrm: (key: string, stage: import("./types").CrmStage, note: string) => http.call("/api/customers/crm", { key, stage, note }),
    list: (filter: CustomerFilter, signal?: AbortSignal) => http.get<CustomerList>("/api/customers?" + customerQuery(filter), signal),
    csvUrl: (filter: CustomerFilter) => http.baseURL + "/api/customers?csv=1&" + customerQuery(filter),
  },
};

export interface SheetReport { columns?: Record<string, string>; skipped?: number; invalidCells?: string[]; missingPrices?: number }
export interface SheetPreview extends SheetReport { count: number; title: string[]; sample: string[][] }
export interface SheetState extends SheetReport { key?: string; error?: string; lastSyncAt?: number; stale?: boolean; warning?: boolean }
export interface SheetLink extends SheetState { link: string; kind: "products" | "contacts" }

export interface CustomerFilter { search: string; tagId: string; withPhone: boolean; stage?: string }
const customerQuery = ({ search, tagId, withPhone, stage }: CustomerFilter) =>
  `search=${encodeURIComponent(search.trim())}&tag=${encodeURIComponent(tagId)}&withPhone=${withPhone ? 1 : ""}&stage=${encodeURIComponent(stage ?? "")}`;
