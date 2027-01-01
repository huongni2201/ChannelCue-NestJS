// Phễu nhắc lại khách im lặng theo thẻ (drip follow-up).
import { isWithinHours, otherFieldPage, silencedByConfig } from "./reply-rules.mjs";
import type { Channel } from "../channels/channel.mjs";
import { maybeSent } from "../../../infrastructure/errors.js";

const MIN_MINUTES = 30;
const MAX_MINUTES = 4320;
const FB_WINDOW_MS = 24 * 3600e3;
const LOOKBACK_MS = 4 * 86400e3;
const MAX_PER_ROUND = 20;
const MAX_ATTEMPTS = 3;
const SEND_DEADLINE_MS = 120_000;

// Hạn tổng cho một lượt gửi: kênh không đi qua client HTTP chung (Zalo cá nhân) cũng không được giữ cả vòng nhắc.
function withDeadline(work: Promise<unknown>) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("Quá hạn gửi, không rõ kết quả"), { code: "ECONNABORTED" })), SEND_DEADLINE_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const parseTags = (s: unknown): string[] => {
  try {
    const parsed = JSON.parse(String(s || "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const defaultPause = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 3000 + Math.floor(Math.random() * 5000)));

export interface Database {
  exec(sql: string, params?: unknown[]): Promise<unknown>;
  all(sql: string, params?: unknown[]): Promise<any[]>;
  get(sql: string, params?: unknown[]): Promise<any>;
}

interface DripChannels {
  require(id: string): Pick<Channel, "send">;
}

interface DripInbox {
  recordMessage(channel: string, contactId: string, msg: any): Promise<unknown>;
}

export interface DripRule {
  id: string;
  tagId: string;
  afterMinutes: number;
  text: string;
  active: boolean;
}

export interface ConvState {
  key: string;
  channel: string;
  contactId: string;
  kind?: string;
  tags: string[];
  resolved: boolean;
  takeoverUntil: number;
  assignee?: string;
  lastCustomerAt: number | null;
  lastOutboundAt: number | null;
}

interface DripDue {
  key: string;
  channel: string;
  contactId: string;
  ruleId: string;
  text: string;
}

export function normalizeDripRules(v: unknown): DripRule[] {
  if (!Array.isArray(v)) return [];
  const out: DripRule[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const tagId = String(raw.tagId ?? "").trim();
    const text = String(raw.text ?? "").trim().slice(0, 1000);
    if (!tagId || !text) continue;
    const parsed = Number(raw.afterMinutes);
    const afterMinutes = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number.isFinite(parsed) ? Math.round(parsed) : MIN_MINUTES));
    const id = String(raw.id ?? "").trim() || `${tagId}:${afterMinutes}`;
    const active = raw.active === undefined ? true : Boolean(raw.active);
    out.push({ id, tagId, afterMinutes, text, active });
  }
  return out;
}

export function dueFollowUps(convs: ConvState[], rules: DripRule[], sent: Set<string>, now: number): DripDue[] {
  const activeRules = rules
    .filter((r) => r.active && r.tagId && r.text)
    .slice()
    .sort((a, b) => a.afterMinutes - b.afterMinutes);
  if (!activeRules.length) return [];

  const due: DripDue[] = [];
  for (const c of convs) {
    if (c.resolved || c.kind === "group") continue;
    if (c.takeoverUntil > now) continue;
    if (!c.tags?.length) continue;
    if (c.lastOutboundAt == null) continue;
    if (c.lastCustomerAt != null && c.lastCustomerAt >= c.lastOutboundAt) continue;
    if (c.channel === "fb" && (c.lastCustomerAt == null || now - c.lastCustomerAt > FB_WINDOW_MS)) continue;

    for (const r of activeRules) {
      if (!c.tags.includes(r.tagId)) continue;
      if (sent.has(`${c.key}|${r.id}`)) continue;
      if (now - c.lastOutboundAt < r.afterMinutes * 60_000) continue;
      due.push({ key: c.key, channel: c.channel, contactId: c.contactId, ruleId: r.id, text: r.text });
      break;
    }
  }
  return due;
}

export async function loadConvStates(db: Database, since: number, key?: string): Promise<ConvState[]> {
  const rows = await db.all(
    `SELECT c.key, c.channel, c.contact_id, c.kind, c.tags, c.resolved, c.human_takeover_until, c.assignee,
        (SELECT max(m.sent_at) FROM messages m WHERE m.conversation_key = c.key AND m.role = 'customer') AS last_customer_at,
        (SELECT max(m.sent_at) FROM messages m WHERE m.conversation_key = c.key AND m.role IN ('bot', 'staff')) AS last_outbound_at
      FROM conversations c
      WHERE c.channel != 'sandbox' AND c.updated_at >= $1${key ? " AND c.key = $2" : ""}`,
    key ? [since, key] : [since],
  );
  return rows.map((r) => ({
    key: String(r.key),
    channel: String(r.channel),
    contactId: String(r.contact_id),
    kind: String(r.kind || ""),
    tags: parseTags(r.tags),
    resolved: Boolean(r.resolved),
    takeoverUntil: Number(r.human_takeover_until || 0),
    assignee: String(r.assignee || ""),
    lastCustomerAt: r.last_customer_at == null ? null : Number(r.last_customer_at),
    lastOutboundAt: r.last_outbound_at == null ? null : Number(r.last_outbound_at),
  }));
}

export async function runDrip(o: {
  db: Database;
  inbox: DripInbox;
  channels: DripChannels;
  getConfig: () => Record<string, any>;
  now?: number;
  pause?: () => Promise<void>;
  isPaused?: () => boolean;
}): Promise<{ sent: number; failed: number }> {
  const now = o.now ?? Date.now();
  const rules = normalizeDripRules(o.getConfig()?.drip);
  // Bot bị tắt hoặc ngoài giờ hoạt động thì không tự nhắn; tin vẫn tới hạn và đi ở lượt sau.
  const stopped = () => o.getConfig()?.enabled === false || !isWithinHours(o.getConfig()?.activeHours);
  if (!rules.length || o.isPaused?.() || stopped()) return { sent: 0, failed: 0 };

  const sentRows = await o.db.all(
    "SELECT conversation_key, rule_id FROM drip_sent WHERE sending = 1 OR sent_at IS NOT NULL OR attempts >= $1",
    [MAX_ATTEMPTS],
  );
  const sentSet = new Set<string>(sentRows.map((r) => `${r.conversation_key}|${r.rule_id}`));
  const convs = await loadConvStates(o.db, now - LOOKBACK_MS);
  const allowed = (c: ConvState) => !otherFieldPage(c.key) && !silencedByConfig(o.getConfig(), c.key, c.assignee);
  const due = dueFollowUps(convs.filter(allowed), rules, sentSet, now).slice(0, MAX_PER_ROUND);

  const pause = o.pause ?? defaultPause;
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < due.length; i++) {
    const candidate = due[i];
    if (i > 0) await pause();
    if (o.isPaused?.() || stopped()) break;
    // Đọc lại cả lượt đầu vì cấu hình và hội thoại có thể đổi kể từ khi lấy danh sách.
    const at = o.now ?? Date.now();
    const fresh = await loadConvStates(o.db, at - LOOKBACK_MS, candidate.key);
    const item = dueFollowUps(fresh.filter(allowed), normalizeDripRules(o.getConfig()?.drip), sentSet, at).find(d => d.ruleId === candidate.ruleId);
    if (!item) continue;
    // Nếu mất kết nối DB sau khi gửi, giữ sending để đối soát.
    const claim = await o.db.get(
      `INSERT INTO drip_sent (conversation_key, rule_id, attempts, sending)
       VALUES ($1, $2, 1, 1)
       ON CONFLICT(conversation_key, rule_id) DO UPDATE
       SET attempts = attempts + 1, sending = 1, error = NULL
       WHERE sent_at IS NULL AND sending = 0 AND attempts < $3
       RETURNING attempts`,
      [item.key, item.ruleId, MAX_ATTEMPTS],
    );
    if (!claim) continue;
    const owner = [item.key, item.ruleId, claim.attempts];
    try {
      await withDeadline(o.channels.require(item.channel).send(item.contactId, item.text));
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      // Không rõ kết quả thì giữ sending = 1: có thể khách đã nhận, không tự gửi lại.
      await o.db.exec(
        `UPDATE drip_sent SET sending = $5, error = $4
         WHERE conversation_key = $1 AND rule_id = $2 AND attempts = $3 AND sending = 1`,
        [...owner, msg, maybeSent(err) ? 1 : 0],
      );
      failed++;
      continue;
    }
    const saved = await o.db.get(
      `UPDATE drip_sent SET sending = 0, sent_at = $4
       WHERE conversation_key = $1 AND rule_id = $2 AND attempts = $3 AND sending = 1
       RETURNING sent_at`,
      [...owner, o.now ?? Date.now()],
    );
    if (!saved) throw new Error("Không xác nhận được lượt nhắc đã gửi");
    await o.inbox.recordMessage(item.channel, item.contactId, { role: "bot", text: item.text, source: "drip" });
    sent++;
  }

  return { sent, failed };
}
