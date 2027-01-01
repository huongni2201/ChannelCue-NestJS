// Hộp thư chung: mọi cuộc chat của Zalo, Zalo OA, Fanpage, Telegram ở một chỗ (SQLite).
//
// "Tiếp quản": nhân viên trả lời tay thì bot im cho cuộc đó trong TAKEOVER_MINUTES phút
// (mặc định 120), tự trả lại cho bot khi hết hạn. Nhân viên trả lời ngay trên điện
// thoại (Zalo, Messenger) cũng được nhận ra và tính là tiếp quản.

import { isCrmStage } from "./crm.mjs";
import { linkMessage } from "../../../infrastructure/ai-trace/index.js";
import { asError } from "../../../infrastructure/errors.js";

export const TAKEOVER_MINUTES = 120;
const RETENTION_DAYS = 90;
const UNANSWERED_WINDOW_MS = 24 * 3600e3;   // khách nhắn lâu hơn thì đánh dấu cũng không kịp trả lời nữa
const SEEN_KEEP_MS = 7 * 86400e3;   // nền tảng không gửi lại tin cũ hơn mức này

type CrmMessage = { role: string; text: string; name: string; at: number; kind?: string; sender?: string | null };

const parseTags = (s: string) => { try { return JSON.parse(s || "[]"); } catch { return []; } };

export class Inbox {
  autoTags?: (text: string) => string[];
  pickAssignee?: (load: Record<string, number>) => string | null;
  afterRecord?: (channel: string, contactId: string, message: CrmMessage) => Promise<void>;
  onCrmError?: (error: Error) => void;
  private readonly sending = new Map<string, { open: number; keep: boolean; before: Promise<number>; mine: number }>();
  constructor(readonly db: import("./erp-repository.mjs").Database) {}

  // Mã tin đã nhận (chống webhook gửi lại, kể cả sau khi mở lại app): dùng bảng reminded, khoá (kind, item_key) là duy nhất.
  async hasSeen(messageId: string) { return !!(await this.db.get("SELECT 1 FROM reminded WHERE kind = 'tin-den' AND item_key = $1", [messageId])); }
  /** Một dòng cho mỗi tin đã xử lý, không chứa nội dung tin; giữ 2000 dòng gần nhất. */
  async recordDecision(d: { conversation: string; messageId?: string; outcome: string; reason?: string; sources?: string[]; model?: string }) {
    const row = await this.db.get(`INSERT INTO reply_decisions(at, conversation_key, message_id, outcome, reason, sources, model)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [Date.now(), d.conversation, d.messageId ?? null, d.outcome, d.reason?.slice(0, 200) ?? null, JSON.stringify(d.sources ?? []), d.model ?? null]);
    await this.db.exec("DELETE FROM reply_decisions WHERE id <= $1", [Number(row?.id) - 2000]);
  }
  async recentDecisions(limit = 100) {
    return (await this.db.all("SELECT * FROM reply_decisions ORDER BY id DESC LIMIT $1", [limit])).map((r) => ({ ...r, sources: JSON.parse(r.sources || "[]") }));
  }

  /** false = mã này đã có. */
  async markSeen(messageId: string) {
    return !!(await this.db.get("INSERT INTO reminded(kind, item_key) VALUES ('tin-den', $1) ON CONFLICT DO NOTHING RETURNING item_key", [messageId]));
  }

  async pruneOld() {
    await this.db.exec("DELETE FROM reminded WHERE kind IN ('tin-den', 'crm-cho') AND reminded_at < $1", [new Date(Date.now() - SEEN_KEEP_MS).toISOString()]);
    const cutoff = Date.now() - RETENTION_DAYS * 86400e3;
    await this.db.exec("DELETE FROM messages WHERE sent_at < $1", [cutoff]);
    // Cuộc đã gắn thẻ giữ lại (không còn tin) để danh sách khách cho remarketing không mất nhóm.
    await this.db.exec("DELETE FROM conversations WHERE updated_at < $1 AND tags = '[]' AND key NOT IN (SELECT customer_key FROM crm_customer)", [cutoff]);
  }

  /** role: customer | bot | staff | error (ghi chú cho chủ: tin không gửi tới khách được). Trả khoá cuộc. Có `messageId` đã ghi rồi thì bỏ qua. */
  /** `at`: giờ nền tảng ghi tin (ms). Tin về trễ hay phát lại phải giữ giờ đó, không thì cửa sổ 24 giờ tính sai. */
  async recordMessage(channel: string, contactId: string, { role, text, name, kind, tokens, source, messageId, onSaved, sender, at }: {at?: number; sender?: string | null; role: string; text: string; name?: string | null; kind?: string; tokens?: number; source?: string; messageId?: string; onSaved?: (messageId: number) => void }) {
    const saved = await this.db.transaction(async () => {
      const key = `${channel}:${contactId}`;
      if (messageId && !(await this.markSeen(messageId))) return { key };   // cùng giao dịch: ghi tin lỗi thì mã cũng chưa bị đánh dấu
      const now = Date.now();
      const sentAt = at && at < now ? at : now;
      if (role === "staff" && String(text).trim().length >= 15) {
        // Nhân viên trả lời tay câu khách vừa hỏi (≤ 30 phút) → cặp hỏi–đáp chờ chủ duyệt cho bot học.
        // Thường bot đã trả lời trước (sai/thiếu) rồi nhân viên mới vào → lấy tin khách gần nhất trong 4 tin cuối.
        const question = (await this.db.all("SELECT role, text, sent_at FROM messages WHERE conversation_key = $1 ORDER BY id DESC LIMIT 4", [key])).find((x) => x.role === "customer");
        if (question && sentAt - question.sent_at < 30 * 60e3) await this.saveLesson(question.text.replace(/^[^:\n]{1,40}: /, ""), text, "pending", key);
      }
      await this.db.exec(`INSERT INTO conversations (key, channel, contact_id, name, kind, unread_count, last_message, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT(key) DO UPDATE SET name = coalesce(excluded.name, conversations.name), kind = coalesce(excluded.kind, conversations.kind),
          unread_count = CASE WHEN $9 = 'customer' THEN conversations.unread_count + 1 ELSE conversations.unread_count END,
          resolved = CASE WHEN $10 = 'customer' THEN 0 ELSE conversations.resolved END,
          last_message = excluded.last_message, updated_at = excluded.updated_at`, [key, channel, String(contactId), name ?? null, kind ?? null, role === "customer" ? 1 : 0, String(text).slice(0, 120), now, role, role]);
      // Đọc hàng cuộc chat một lần (khi cần) cho cả gắn thẻ, chia người phụ trách và afterRecord.
      let conv; const conversation = async () => (conv ??= await this.getConversation(key));
      // Tự gắn thẻ: tin khách chứa từ khoá của thẻ nào thì thêm thẻ đó (không bao giờ tự gỡ).
      if (role === "customer" && channel !== "sandbox" && this.autoTags) {
        const extra = this.autoTags(String(text));
        if (extra.length) {
          const current = parseTags((await conversation())?.tags);
          if (extra.some((id) => !current.includes(id))) await this.setTags(key, [...new Set([...current, ...extra])]);
        }
      }
      // Chia tự động: khách nhắn vào cuộc chưa ai phụ trách → giao cho nhân viên đang ít cuộc nhất.
      if (role === "customer" && channel !== "sandbox" && this.pickAssignee && !(await conversation())?.assignee) {
        const id = this.pickAssignee(await this.loadStaff());
        if (id) await this.assign(key, id);
      }
      const row = await this.db.get("INSERT INTO messages (conversation_key, role, text, sent_at, tokens, source, sender) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", [key, role, String(text), sentAt, tokens ?? null, source ?? null, sender ?? null]);
      if (row) onSaved?.(Number(row.id));
      if (row && role === "bot") linkMessage("outgoing", Number(row.id), String(text));
      if (!this.afterRecord) return { key };
      const id = String(row!.id);
      await this.db.exec("INSERT INTO reminded(kind, item_key) VALUES ('crm-cho', $1)", [id]);
      return { key, id, message: { role, text: String(text), name: name ?? (await conversation())?.name, at: sentAt, kind: kind ?? (await conversation())?.kind, sender } };
    });
    if (saved.message) await this.syncCrm(saved.id, channel, contactId, saved.message);
    return saved.key;
  }

  // CRM chạy trong giao dịch riêng, sau khi tin đã lưu: CRM lỗi không làm mất tin. Còn dấu 'crm-cho' là còn phải làm bù.
  private async syncCrm(id: string, channel: string, contactId: string, message: CrmMessage) {
    try {
      await this.db.transaction(async () => {
        if (!(await this.db.get("SELECT 1 FROM reminded WHERE kind = 'crm-cho' AND item_key = $1", [id]))) return;
        await this.afterRecord!(channel, contactId, message);
        await this.db.exec("DELETE FROM reminded WHERE kind = 'crm-cho' AND item_key = $1", [id]);
      });
    } catch (caught) { this.onCrmError?.(asError(caught)); }
  }

  /** Chép bù sang CRM những tin lần trước bị lỗi (hoặc app dừng giữa chừng). Dấu quá 7 ngày bị dọn. */
  async retryCrm() {
    if (!this.afterRecord) return;
    const rows = await this.db.all(`SELECT r.item_key AS id, m.role, m.text, m.sent_at, m.sender, c.channel, c.contact_id, c.name, c.kind FROM reminded r
        JOIN messages m ON m.id = CAST(r.item_key AS INTEGER) JOIN conversations c ON c.key = m.conversation_key
      WHERE r.kind = 'crm-cho' ORDER BY m.id LIMIT 200`);
    for (const r of rows) await this.syncCrm(r.id, r.channel, r.contact_id, { role: r.role, text: r.text, name: r.name, at: r.sent_at, kind: r.kind, sender: r.sender });
  }

  // App dừng giữa lúc AI đang nghĩ thì câu trả lời mất luôn: lúc mở lại chỉ đánh dấu cần người, không tự hỏi AI hay gửi bù.
  // `skip` = danh sách bỏ qua. Nhóm không tính: tin không gọi tên bot vốn không được trả lời.
  async flagUnanswered(skip: string[] = []) {
    const rows = await this.db.all(`SELECT c.key, c.channel, c.contact_id FROM conversations c
        JOIN messages m ON m.id = (SELECT max(id) FROM messages WHERE conversation_key = c.key AND role <> 'note')
      WHERE m.role = 'customer' AND m.sent_at > $1 AND c.human_takeover_until <= $2 AND c.resolved = 0
        AND c.channel <> 'sandbox' AND coalesce(c.kind, '') <> 'group'`, [Date.now() - UNANSWERED_WINDOW_MS, Date.now()]);
    for (const c of rows.filter((r) => !skip.includes(r.key))) {
      await this.recordMessage(c.channel, c.contact_id, { role: "error", text: "App dừng khi khách chưa được trả lời. Cần người trả lời khách." });
    }
  }

  /** n tin gần nhất (cũ → mới) để làm ngữ cảnh cho AI. */
  async lastCustomerMessageId(key: string) {
    const row = await this.db.get("SELECT id FROM messages WHERE conversation_key = $1 AND role = 'customer' ORDER BY id DESC LIMIT 1", [key]);
    return row ? Number(row.id) : null;
  }

  /** Như recentMessages, kèm giờ gửi — cho AI Inspector. */
  async recentMessagesForTrace(key: string, n: number) {
    return (await this.db.all("SELECT id, role, text, sent_at FROM messages WHERE conversation_key = $1 AND role NOT IN ('error', 'note') ORDER BY id DESC LIMIT $2", [key, n])).reverse() as { id: number; role: string; text: string; sent_at: number }[];
  }

  async recentMessages(key: string, n: number): Promise<{ id: number; role: string; text: string; source: string | null }[]> {
    return ((await this.db.all("SELECT id, role, text, source FROM messages WHERE conversation_key = $1 AND role NOT IN ('error', 'note') ORDER BY id DESC LIMIT $2", [key, n])) as { id: number; role: string; text: string; source: string | null }[]).reverse();
  }

  async getConversation(key: string) { return await this.db.get("SELECT * FROM conversations WHERE key = $1", [key]); }

  // `staffId` = id nhân viên đang xem: chỉ thấy cuộc của mình và cuộc chưa giao ai. Chủ truyền null.
  // `filter` như các nút ở Hộp thư ("" = mọi cuộc, kể cả đã xong); lọc ở đây để cuộc cũ không lọt khỏi trang đầu.
  async listConversations(query = "", limit = 100, staffId = null, filter = "", tag = "") {
    const q = `%${query}%`;
    return (await this.db.all(`SELECT key, channel, contact_id, name, kind, unread_count, last_message, updated_at, human_takeover_until, assignee, tags, resolved,
          (SELECT CASE role WHEN 'error' THEN 'customer' ELSE role END FROM messages WHERE messages.conversation_key = conversations.key AND role <> 'note' ORDER BY id DESC LIMIT 1) AS last_role
        FROM conversations WHERE channel != 'sandbox' AND ($1 = '' OR fold(name) LIKE fold($2) OR fold(last_message) LIKE fold($3) OR fold(contact_id) LIKE fold($4))
          AND ($5::text IS NULL OR assignee IS NULL OR assignee = $6)
          AND ($8 = '' OR ($9 = 'done' AND resolved = 1) OR ($10 <> 'done' AND coalesce(resolved, 0) = 0
            AND ($11 <> 'unread' OR unread_count > 0) AND ($12 <> 'human' OR human_takeover_until > $13) AND ($14 <> 'unassigned' OR assignee IS NULL)))
          AND ($15 = '' OR EXISTS (SELECT 1 FROM json_each(coalesce(nullif(tags, ''), '[]')) WHERE value = $16))
        ORDER BY updated_at DESC LIMIT $7`, [query, q, q, q, staffId, staffId, limit, filter, filter, filter, filter, filter, Date.now(), filter, tag, tag]))
      .map((c) => ({ ...c, tags: parseTags(c.tags), humanActive: c.human_takeover_until > Date.now() }));
  }

  async markRead(key: string) { await this.db.exec("UPDATE conversations SET unread_count = 0 WHERE key = $1", [key]); }

  async listMessages(key: string, limit = 200) {
    return (await this.db.all("SELECT id, role, text, sent_at, tokens, source FROM messages WHERE conversation_key = $1 ORDER BY id DESC LIMIT $2", [key, limit])).reverse();
  }

  /** Lúc khách nhắn gần nhất qua một kênh (ms), 0 nếu chưa có. */
  async lastCustomerAt(channel: string) {
    return Number((await this.db.get("SELECT max(sent_at) AS at FROM messages WHERE conversation_key LIKE $1 AND role = 'customer'", [channel + ":%"]))?.at) || 0;
  }

  /** Tin đã gửi cho khách (bot + nhân viên) sau mã `after`, tối đa 50 tin mới nhất. */
  async repliesSince(key: string, after: number, since: number) {
    return (await this.db.all(`SELECT id, text FROM messages WHERE conversation_key = $1 AND id > $2 AND sent_at >= $3 AND role IN ('bot', 'staff')
      ORDER BY id DESC LIMIT 50`, [key, after, since])).reverse();
  }

  async isTakenOver(key: string) {
    const c = await this.db.get("SELECT human_takeover_until FROM conversations WHERE key = $1", [key]);
    return !!c && c.human_takeover_until > Date.now();
  }

  /** Chỉ kéo dài, không rút ngắn: tin cũ về muộn không được huỷ lần tiếp quản mới hơn (trả cho bot thì dùng returnToBot). */
  async takeOver(key: string, minutes = TAKEOVER_MINUTES) {
    await this.db.exec("UPDATE conversations SET human_takeover_until = max(coalesce(human_takeover_until, 0), $1) WHERE key = $2", [Date.now() + minutes * 60e3, key]);
  }

  /** Tiếp quản cho một lượt gửi tay. Gọi hàm trả về đúng một lần: `keep` = tin đã (hoặc có thể đã) tới khách.
   *  Chỉ trả cuộc về cho bot khi mọi lượt đang gửi dở đều chắc chắn hỏng. */
  async takeOverForSend(key: string) {
    const until = async () => Number((await this.db.get("SELECT human_takeover_until FROM conversations WHERE key = $1", [key]))?.human_takeover_until) || 0;
    let hold = this.sending.get(key);
    if (!hold) this.sending.set(key, hold = { open: 0, keep: false, before: until(), mine: 0 });
    hold.open++;
    const done = async (keep: boolean) => {
      hold.keep ||= keep;
      if (--hold.open) return;
      this.sending.delete(key);
      if (!hold.keep && hold.mine) await this.db.exec("UPDATE conversations SET human_takeover_until = $1 WHERE key = $2 AND human_takeover_until = $3", [await hold.before, key, hold.mine]);
    };
    try {
      await hold.before;
      await this.takeOver(key);
      hold.mine = Math.max(hold.mine, await until());
    } catch (error) {
      // Không tiếp quản được: lượt này coi như chưa bắt đầu, không để kẹt các lượt sau.
      if (!--hold.open) this.sending.delete(key);
      throw error;
    }
    return done;
  }

  // `person` = "kênh:mã người". Chat 1-1 thì trùng khoá cuộc.
  async readMemory(person: string) {
    try {
      const r = await this.db.get("SELECT memory FROM customer_memory WHERE person = $1", [person]);
      return JSON.parse(r?.memory || "{}");
    } catch { return {}; }
  }
  saveMemory(person: string, extra: Record<string, unknown>) {
    return this.db.transaction(async () => {
      const merged = { ...await this.readMemory(person) };
      for (const [k, v] of Object.entries(extra || {})) {
        const s = String(v ?? "").trim().slice(0, 300);
        if (s) merged[String(k).slice(0, 40)] = s; else delete merged[k];
      }
      await this.db.exec(`INSERT INTO customer_memory (person, memory, updated_at) VALUES ($1, $2, $3)
        ON CONFLICT(person) DO UPDATE SET memory = excluded.memory, updated_at = excluded.updated_at`, [person, JSON.stringify(merged), Date.now()]);
      return merged;
    });
  }

  // ---- Bot tự học: status = 'pending' (chờ chủ duyệt) | 'approved' (đưa vào tài liệu) | 'missing' (tài liệu chưa có)
  async saveLesson(question: string, answer: string, status: string, key: string) {
    question = String(question || "").trim().slice(0, 600); answer = String(answer || "").trim().slice(0, 2000);
    if (question.length < 4) return;
    await this.db.transaction(async () => {
      const existing = await this.db.get("SELECT id FROM learned_answers WHERE question = $1 AND status = $2", [question, status]);
      if (existing) await this.db.exec("UPDATE learned_answers SET answer = $1, created_at = $2, conversation_key = $3 WHERE id = $4", [answer, Date.now(), key ?? null, existing.id]);
      else await this.db.exec("INSERT INTO learned_answers (question, answer, status, conversation_key, created_at) VALUES ($1, $2, $3, $4, $5)", [question, answer, status, key ?? null, Date.now()]);
    });
  }
  async listLessons(status: string) { return await this.db.all("SELECT id, question, answer, status, conversation_key, created_at FROM learned_answers WHERE status = $1 ORDER BY created_at DESC LIMIT 300", [status]); }
  /** Mọi câu đã duyệt (không trần): dùng để dựng tệp kiến thức; listLessons chỉ cho giao diện. */
  async approvedLessons() { return await this.db.all("SELECT question, answer FROM learned_answers WHERE status = 'approved' ORDER BY created_at DESC"); }
  async editLesson(id: number, { question, answer, status }: { question?: string; answer?: string; status?: string }) {
    if (status === "deleted") return await this.db.exec("DELETE FROM learned_answers WHERE id = $1", [id]);
    await this.db.exec("UPDATE learned_answers SET question = coalesce($1, question), answer = coalesce($2, answer), status = coalesce($3, status), created_at = $4 WHERE id = $5", [question ?? null, answer ?? null, status ?? null, Date.now(), id]);
  }

  // Ghi chú nội bộ: chỉ người trong shop thấy, không gửi khách, không vào ngữ cảnh AI, không đổi tin cuối.
  async addNote(key: string, text: string, source: string) {
    await this.db.exec("INSERT INTO messages (conversation_key, role, text, sent_at, source) VALUES ($1, 'note', $2, $3, $4)", [key, String(text).slice(0, 2000), Date.now(), source ?? null]);
  }
  async setTags(key: string, tagIds: string[]) { await this.db.exec("UPDATE conversations SET tags = $1 WHERE key = $2", [JSON.stringify(tagIds), key]); }
  // Danh sách khách (trang Khách hàng, xuất CSV): mỗi người một dòng — người có ghi nhớ (kể cả thành viên
  // nhóm Zalo) + cuộc 1-1 chưa có ghi nhớ. Không tính cuộc nhóm, không tính khung Thử bot.
  /** Cùng điều kiện với `customers()`, chỉ tra một khách. */
  async hasCustomer(key: string) {
    if (key.startsWith("sandbox:")) return false;
    return !!await this.db.get(`SELECT 1 FROM customer_memory WHERE person = $1
      UNION ALL SELECT 1 FROM conversations WHERE key = $1 AND channel != 'sandbox' AND coalesce(kind, '') != 'group' LIMIT 1`, [key]);
  }

  async customers() {
    const rows = await this.db.all("SELECT customer_key, stage, note, updated_at FROM crm_customer");
    const crm = new Map(rows.map(row => [row.customer_key, row]));
    return (await this.db.all(`
      SELECT n.person AS key, n.memory, max(n.updated_at, coalesce(c.updated_at, 0)) AS updated_at, c.name, c.tags, c.assignee, c.kind FROM customer_memory n LEFT JOIN conversations c ON c.key = n.person
        WHERE n.person NOT LIKE 'sandbox:%'
      UNION ALL
      SELECT c.key, '{}', c.updated_at, c.name, c.tags, c.assignee, c.kind FROM conversations c
        WHERE c.channel != 'sandbox' AND coalesce(c.kind, '') != 'group' AND c.key NOT IN (SELECT person FROM customer_memory)
      ORDER BY updated_at DESC`)).map((r) => {
      let memory: Record<string, string> = {}; try { memory = JSON.parse(r.memory || "{}"); } catch {}
      const i = r.key.indexOf(":");
      const record = crm.get(r.key);
      const stage = isCrmStage(record?.stage) ? record.stage : "new";
      return { stage, crmNote: String(record?.note ?? ""), crmUpdatedAt: record?.updated_at ?? null, key: r.key, channel: r.key.slice(0, i), contactId: r.key.slice(i + 1), name: memory["Tên"] || r.name || "", memory,
        tags: parseTags(r.tags), assignee: r.assignee, updatedAt: r.updated_at, hasConversation: r.kind != null };
    });
  }
  async setDone(key: string, resolved: boolean) { await this.db.exec("UPDATE conversations SET resolved = $1 WHERE key = $2", [resolved ? 1 : 0, key]); }
  async removeTag(id: string) {
    // Một câu UPDATE thay vì đọc rồi ghi từng cuộc; LIKE chỉ lọc sơ để khỏi parse mọi hàng.
    await this.db.exec(`UPDATE conversations SET tags = (SELECT coalesce(json_group_array(value), '[]') FROM json_each(tags) WHERE value <> $1)
      WHERE tags LIKE $2`, [id, `%"${id}"%`]);
  }

  // Thống kê `day` ngày qua: theo người gửi tay (nguon) — số tin, số cuộc, thời gian trả lời trung bình
  // (từ tin khách đầu tiên chưa ai trả lời tới tin nhân viên kế tiếp); theo thẻ — số cuộc.
  async getStats(day = 7) {
    const cutoff = Date.now() - day * 86400e3, person: Record<string, { messages: number; conversations: Set<string>; totalMs: number; replies: number }> = {}, pending: Record<string, number> = {};
    for (const t of await this.db.all("SELECT conversation_key, role, sent_at, source FROM messages WHERE sent_at > $1 AND role IN ('customer', 'staff') AND conversation_key NOT LIKE 'sandbox:%' ORDER BY id", [cutoff])) {
      if (t.role === "customer") { pending[t.conversation_key] ??= t.sent_at; continue; }
      const n = (person[t.source || "Chủ shop"] ??= { messages: 0, conversations: new Set(), totalMs: 0, replies: 0 });
      n.messages++; n.conversations.add(t.conversation_key);
      if (pending[t.conversation_key]) { n.totalMs += t.sent_at - pending[t.conversation_key]; n.replies++; delete pending[t.conversation_key]; }
    }
    const tagCounts: Record<string, number> = {};
    for (const c of await this.db.all("SELECT tags FROM conversations WHERE updated_at > $1 AND channel != 'sandbox'", [cutoff])) for (const id of parseTags(c.tags)) tagCounts[id] = (tagCounts[id] || 0) + 1;
    const byStaff = Object.fromEntries((await this.db.all("SELECT assignee, count(*) AS n, sum(resolved) AS resolved FROM conversations WHERE updated_at > $1 AND assignee IS NOT NULL GROUP BY assignee", [cutoff])).map((r) => [r.assignee, { conversations: r.n, resolved: r.resolved }]));
    return {
      people: Object.entries(person).map(([name, n]) => ({ name, messages: n.messages, conversations: n.conversations.size, avgReplySeconds: n.replies ? Math.round(n.totalMs / n.replies / 1000) : null })),
      tagCounts, byStaff, unanswered: Object.keys(pending).length,
    };
  }

  async assign(key: string, staffId: string | null) { await this.db.exec("UPDATE conversations SET assignee = $1 WHERE key = $2", [staffId || null, key]); }

  // Số cuộc mỗi nhân viên phụ trách có tin trong 24 giờ qua — để chia đều.
  async loadStaff() {
    return Object.fromEntries((await this.db.all("SELECT assignee, count(*) AS n FROM conversations WHERE assignee IS NOT NULL AND updated_at > $1 GROUP BY assignee", [Date.now() - 86400e3])).map((r) => [r.assignee, r.n]));
  }

  async returnToBot(key: string) { await this.db.exec("UPDATE conversations SET human_takeover_until = 0 WHERE key = $1", [key]); }

  async totalUnread(staffId = null) {
    return (await this.db.get("SELECT coalesce(sum(unread_count), 0) AS n FROM conversations WHERE channel != 'sandbox' AND ($1::text IS NULL OR assignee IS NULL OR assignee = $2)", [staffId, staffId]))?.n ?? 0;
  }
}
