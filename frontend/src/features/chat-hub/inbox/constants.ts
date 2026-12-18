import type { Conversation, Message } from "../types";

export type FilterId = "all" | "unread" | "human" | "unassigned" | "done";

/** Each filter is a predicate over a conversation; the list applies the selected one. */
export const FILTERS: { id: FilterId; label: string; matches: (c: Conversation) => boolean }[] = [
  { id: "all", label: "Tất cả", matches: () => true },
  { id: "unread", label: "Chưa đọc", matches: (c) => c.unread_count > 0 },
  { id: "human", label: "Đang trả lời tay", matches: (c) => !!c.humanActive },
  { id: "unassigned", label: "Chưa giao", matches: (c) => !c.assignee },
  { id: "done", label: "Đã xong", matches: () => true },
];

/** The "done" filter shows resolved chats; every other filter hides them. */
export const matchesFilter = (c: Conversation, filterId: FilterId) =>
  (filterId === "done" ? !!c.resolved : !c.resolved) && FILTERS.find((f) => f.id === filterId)!.matches(c);

export const ROLE_LABELS: Record<Message["role"], string> = { khach: "", bot: "Bot", nhan_vien: "Nhân viên", loi: "Chưa gửi tới khách", ghi_chu: "Ghi chú nội bộ" };

export const BUBBLE_STYLES: Record<Message["role"], string> = {
  khach: "self-start rounded-bl-sm border bg-card",
  bot: "self-end rounded-br-sm bg-primary-soft",
  nhan_vien: "self-end rounded-br-sm bg-primary text-primary-foreground",
  loi: "self-end rounded-br-sm border border-destructive-border bg-destructive-soft text-[13px] text-destructive",
  ghi_chu: "max-w-[85%] self-center border border-dashed border-warning bg-note text-[13px]",
};

/** The DB returns tag ids as a JSON string; the API as an array. */
export const parseTagIds = (tags: string[] | string | undefined): string[] => (Array.isArray(tags) ? tags : JSON.parse(tags || "[]"));
