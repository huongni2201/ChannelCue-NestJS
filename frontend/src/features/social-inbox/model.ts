// Shapes and helpers of the Hộp thư tab: the server sends one flat item per message/comment; the UI groups them into chats.

const PLATFORM: Record<string, { name: string; color: string }> = {
  facebook: { name: "Facebook", color: "var(--fb)" },
  zalo: { name: "Zalo", color: "var(--zalo)" },
};
export const platformOf = (id: string) => PLATFORM[id] ?? { name: id, color: "#888" };

interface InboxAccount { id: string; label: string; platform: string; live?: string; lastPollAt?: string; nextAt?: string; error?: string }
export interface InboxItem {
  id: string; accountId: string; platform: string; kind: "comment" | "message"; status: string; author?: string; at?: string;
  text: string; url?: string; threadId?: string; postUrl?: string; suggestion?: string; sources?: string[]; reply?: { at: string; text: string };
}
export interface InboxData { items: InboxItem[]; accounts: InboxAccount[]; autoScan?: boolean }

/** All items of one chat on one account, oldest first. */
export interface Thread { key: string; accountId: string; platform: string; author: string; items: InboxItem[]; unread: number; lastAt: number; last: InboxItem }

const ms = (t?: string) => { const value = t ? Date.parse(t) : NaN; return Number.isNaN(value) ? 0 : value; };

export function groupThreads(items: InboxItem[]): Thread[] {
  const byKey = new Map<string, InboxItem[]>();
  for (const it of items) {
    // Tên hiển thị trùng nhau rất thường: gộp theo đoạn chat; thiếu mã thì theo bài + tên, không tên thì không gộp.
    const who = it.threadId || (it.author ? `${it.postUrl ?? ""}|${it.author}` : `?${it.id}`);
    const key = `${it.accountId}|${it.kind}|${who}`;
    const list = byKey.get(key);
    if (list) list.push(it); else byKey.set(key, [it]);
  }
  return [...byKey].map(([key, list]) => {
    const sorted = list.sort((a, b) => ms(a.at) - ms(b.at));
    const last = sorted[sorted.length - 1];
    return {
      key, accountId: last.accountId, platform: last.platform, author: last.author || "Ẩn danh", items: sorted, last,
      unread: sorted.filter((it) => it.status === "new").length,
      lastAt: Math.max(...sorted.map((it) => Math.max(ms(it.at), ms(it.reply?.at)))),
    };
  }).sort((a, b) => b.lastAt - a.lastAt);
}

export type ThreadFilter = "" | "new" | "replied" | "read";
export const THREAD_FILTERS: [ThreadFilter, string][] = [["", "Tất cả"], ["new", "Mới"], ["replied", "Đã trả lời"], ["read", "Đã xem"]];
/** "Mới" = anything unread; the others look at the latest item. */
export const threadMatches = (t: Thread, filter: ThreadFilter) => !filter || (filter === "new" ? t.unread > 0 : t.unread === 0 && t.last.status === filter);

/** What the list row shows: our reply when it is the latest word, otherwise the customer's text. */
export const preview = (t: Thread) => (t.last.reply && ms(t.last.reply.at) >= ms(t.last.at) ? "Bạn: " + t.last.reply.text : t.last.text);

export const clock = (t?: string | number) => (t ? new Date(t).toLocaleString("vi-VN") : "—");
const sameDay = (t: number) => new Date(t).toDateString() === new Date().toDateString();
/** "14:05" today, "03/11" otherwise. */
export const shortTime = (t: number) => !t ? "" : sameDay(t)
  ? new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
  : new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
export const dayLabel = (t: number) => sameDay(t) ? "Hôm nay" : new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
export const clockTime = (t: number) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
export const toMs = ms;
