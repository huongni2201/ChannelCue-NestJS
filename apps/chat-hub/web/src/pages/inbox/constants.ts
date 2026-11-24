import type { Conversation, Message, Viewer } from "@/lib/types";

export type FilterId = "all" | "unread" | "human" | "mine" | "unassigned" | "done";

/** Each filter is a predicate over a conversation; the list applies the selected one. */
export const FILTERS: { id: FilterId; label: string; matches: (c: Conversation, viewer: Viewer) => boolean; staffOnly?: boolean }[] = [
  { id: "all", label: "Tất cả", matches: () => true },
  { id: "unread", label: "Chưa đọc", matches: (c) => c.unread_count > 0 },
  { id: "human", label: "Đang trả lời tay", matches: (c) => !!c.humanActive },
  { id: "mine", label: "Của tôi", matches: (c, viewer) => c.assignee === viewer.id, staffOnly: true },
  { id: "unassigned", label: "Chưa giao", matches: (c) => !c.assignee },
  { id: "done", label: "Đã xong", matches: () => true },
];

/** The "done" filter shows resolved chats; every other filter hides them. */
export const matchesFilter = (c: Conversation, filterId: FilterId, viewer: Viewer) =>
  (filterId === "done" ? !!c.resolved : !c.resolved) && FILTERS.find((f) => f.id === filterId)!.matches(c, viewer);

export const ROLE_LABELS: Record<Message["role"], string> = { khach: "", bot: "🤖 Bot", nhan_vien: "👤", loi: "⚠ Chưa gửi tới khách", ghi_chu: "📝 Ghi chú nội bộ" };

export const BUBBLE_STYLES: Record<Message["role"], string> = {
  khach: "self-start rounded-bl-sm border bg-card",
  bot: "self-end rounded-br-sm bg-primary-soft",
  nhan_vien: "self-end rounded-br-sm bg-primary text-primary-foreground",
  loi: "self-end rounded-br-sm border border-destructive-border bg-destructive-soft text-[13px] text-destructive",
  ghi_chu: "max-w-[85%] self-center border border-dashed border-warning bg-note text-[13px]",
};

/** The DB returns tag ids as a JSON string; the API as an array. */
export const parseTagIds = (tags: string[] | string | undefined): string[] => (Array.isArray(tags) ? tags : JSON.parse(tags || "[]"));
