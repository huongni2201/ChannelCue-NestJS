// Vé: câu khách hỏi mà bot chưa trả lời được, gửi cho chủ kèm số #NNNN. Lưu trong bảng tickets.
const MERGE_WINDOW_MS = 600e3;          // vé đang mở của cùng cuộc trong 10 phút thì gộp câu hỏi vào
const KEEP_MS = 3 * 86400e3;    // vé quá 3 ngày thì bỏ
const MAX_TICKETS = 200;            // giữ tối đa 200 vé mới nhất

export function openTickets(db) {
  return {
    async create(key, question, name) {
      const now = Date.now();
      await db.exec("DELETE FROM tickets WHERE created_at < $1", [now - KEEP_MS]);
      const openTicket = await db.get("SELECT ticket_no FROM tickets WHERE conversation_key = $1 AND NOT resolved AND created_at > $2 ORDER BY ticket_no DESC LIMIT 1", [key, now - MERGE_WINDOW_MS]);
      if (openTicket) {
        await db.exec("UPDATE tickets SET question = question || E'\n' || $2 WHERE ticket_no = $1", [openTicket.ticket_no, question]);
        return { ticketNo: String(openTicket.ticket_no) };
      }
      const created = await db.get("INSERT INTO tickets(ticket_no, conversation_key, question, customer_name, created_at) VALUES (nextval('ticket_no_seq'), $1, $2, $3, $4) RETURNING ticket_no", [key, question, name || "", now]);
      await db.exec("DELETE FROM tickets WHERE ticket_no <= (SELECT ticket_no FROM tickets ORDER BY ticket_no DESC OFFSET $1 LIMIT 1)", [MAX_TICKETS]);
      return { ticketNo: String(created.ticket_no) };
    },
    async get(ticketNo) {
      if (!/^\d+$/.test(String(ticketNo))) return null;
      const ticket = await db.get("SELECT ticket_no, conversation_key, question, customer_name, created_at, resolved FROM tickets WHERE ticket_no = $1", [ticketNo]);
      return ticket ? { ...ticket, ticket_no: String(ticket.ticket_no) } : null;
    },
    async close(ticketNo) {
      await db.exec("UPDATE tickets SET resolved = true WHERE ticket_no = $1", [ticketNo]);
    },
  };
}
