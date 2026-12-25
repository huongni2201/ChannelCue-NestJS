import type { Conversation } from "./types";

/** "14:05" for today, "03/11" for older dates. */
export const formatShortTime = (timestamp: number) => {
  const date = new Date(timestamp);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
};

export const formatDateTime = (timestamp: number) => new Date(timestamp).toLocaleString("vi-VN");

export const formatDuration = (seconds: number | null) =>
  seconds == null ? "—" : seconds < 60 ? seconds + " giây" : seconds < 3600 ? Math.round(seconds / 60) + " phút" : (seconds / 3600).toFixed(1) + " giờ";

/** Zalo OA only exposes customer names on paid plans, so fall back to "Khách …1234". */
export const conversationName = (conversation: Pick<Conversation, "name" | "contact_id">) =>
  conversation.name || "Khách …" + String(conversation.contact_id).slice(-4);

export const isTemporaryTunnel = (baseUrl: string) => /trycloudflare\.com/.test(baseUrl);

export const staffName = (staff: { id: string; name: string }[], id: string) => staff.find((member) => member.id === id)?.name || "nhân viên đã xoá";
