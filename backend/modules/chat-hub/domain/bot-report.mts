export interface MsgRow {
  conversation_key: string;
  role: string;
  sent_at: number;
}

export interface BotReport {
  conversations: number;
  botOnly: number;
  botOnlyRate: number;
  avgFirstReplySec: number | null;
  byStaff: { role: string; replies: number }[];
}

const REPLY_ROLES = new Set(["bot", "nhan_vien"]);

/**
 * Báo cáo tỉ lệ bot tự xử lý và thời gian phản hồi đầu (rows đã sắp theo conversation_key, sent_at).
 * Cuộc chỉ có tin của bot (bot chủ động nhắn, không có tin khách) không tính vào cuộc hay thời gian phản hồi.
 */
export function botReport(rows: MsgRow[]): BotReport {
  const grouped = new Map<string, MsgRow[]>();
  const repliesByRole = new Map<string, number>();

  for (const row of rows || []) {
    if (!row?.conversation_key) continue;
    let list = grouped.get(row.conversation_key);
    if (!list) {
      list = [];
      grouped.set(row.conversation_key, list);
    }
    list.push(row);
    if (REPLY_ROLES.has(row.role)) {
      repliesByRole.set(row.role, (repliesByRole.get(row.role) || 0) + 1);
    }
  }

  let conversations = 0;
  let botOnly = 0;
  let totalReplyMs = 0;
  let replySamples = 0;

  for (const list of grouped.values()) {
    let firstCustomerAt: number | null = null;
    let firstReplyAt: number | null = null;
    let hasBotReply = false;
    let hasHuman = false;

    for (const msg of list) {
      if (msg.role === "khach") {
        if (firstCustomerAt === null) firstCustomerAt = Number(msg.sent_at);
        continue;
      }
      if (!REPLY_ROLES.has(msg.role)) continue;
      if (msg.role === "nhan_vien") hasHuman = true;
      if (msg.role === "bot" && firstCustomerAt !== null) hasBotReply = true;
      if (firstCustomerAt !== null && firstReplyAt === null && Number(msg.sent_at) >= firstCustomerAt) {
        firstReplyAt = Number(msg.sent_at);
      }
    }

    if (firstCustomerAt === null) continue;
    conversations += 1;
    if (hasBotReply && !hasHuman) botOnly += 1;
    if (firstReplyAt !== null) {
      totalReplyMs += firstReplyAt - firstCustomerAt;
      replySamples += 1;
    }
  }

  const botOnlyRate = conversations > 0 ? botOnly / conversations : 0;
  const avgFirstReplySec = replySamples > 0 ? Math.round(totalReplyMs / replySamples / 1000) : null;
  const byStaff = [...repliesByRole.entries()]
    .map(([role, replies]) => ({ role, replies }))
    .sort((a, b) => b.replies - a.replies || a.role.localeCompare(b.role));

  return { conversations, botOnly, botOnlyRate, avgFirstReplySec, byStaff };
}
