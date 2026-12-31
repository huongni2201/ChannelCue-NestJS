// HTTP của hội đồng và phiên đang mở (giữ trong sessionStorage để tải lại trang không mất chỗ).
import { api, get } from "@/dashboard/api";
import { navigateTo } from "@/dashboard/navigation";
import { fieldKey } from "@/shared/lib/field";
import type { PostContent } from "@shared/post-content";
import type { Confirmations, PlanFields, ReviewAction, ReviewAI, ReviewView } from "@shared/content-review";

export interface Connections { confirmations: Confirmations; ais: Record<ReviewAI, { ready: boolean; problem: string }> }
export interface Idea extends Partial<PostContent> { id: string; title: string; angle: string; status: "new" | "picked" | "used" | "dropped"; reviewSessionId?: string }
export interface Selection { sessionId?: string; ideaId?: string }

export const selectionKey = () => fieldKey("content-review");
export function readSelection(): Selection {
  try { return JSON.parse(sessionStorage.getItem(selectionKey()) ?? "{}") as Selection; } catch { return {}; }
}
export function saveSelection(selection: Selection, key = selectionKey()): void {
  try { sessionStorage.setItem(key, JSON.stringify(selection)); } catch { /* không lưu được thì chỉ mất chỗ khi tải lại */ }
}
export function openReview(selection: Selection): void {
  saveSelection(selection);
  navigateTo("content-review");
}

export const readIdeas = (signal: AbortSignal) => get<Idea[]>("/api/ideas", signal);
export const readConnections = (signal: AbortSignal) => get<Connections>("/api/content-review/connections", signal);
export const saveConfirmations = (patch: Partial<Confirmations>) => api<Connections>("PUT", "/api/content-review/connections", patch);
export const saveContent = (ideaId: string, content: PostContent) => api("PATCH", `/api/ideas/${ideaId}`, content);
export const openSession = (body: { ideaId: string; plan: PlanFields; mode: "ask" | "auto"; limit: number }) => api<ReviewView>("POST", "/api/content-review/sessions", body);
export const readSession = (id: string, signal: AbortSignal) => get<ReviewView>(`/api/content-review/sessions/${id}`, signal);
export const sendAction = (id: string, revision: number, action: ReviewAction) => api<ReviewView>("POST", `/api/content-review/sessions/${id}/actions`, { ...action, revision });

/** Một thao tác của chủ kênh: đúng thì `true`; lỗi đã được báo và chữ đang nhập cần giữ lại. */
export type Act = (action: ReviewAction) => Promise<boolean>;
