// Phễu nhắc lại khách im lặng theo thẻ (drip follow-up).
import type { Channel } from "../channels/channel.mjs";

const MIN_MINUTES = 30;
const MAX_MINUTES = 4320;
const FB_WINDOW_MS = 24 * 3600e3;
const LOOKBACK_MS = 4 * 86400e3;
const MAX_PER_ROUND = 20;
const MAX_ATTEMPTS = 3;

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

export interface DripChannels {
  require(id: string): Pick<Channel, "send">;
}

export interface DripInbox {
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
  tags: string[];
  resolved: boolean;
  takeoverUntil: number;
  lastCustomerAt: number | null;
  lastOutboundAt: number | null;
}

export interface DripDue {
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
    const text = String(raw.text ?? "").trim();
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
    if (c.resolved) continue;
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

export async function loadConvStates(db: Database, since: number): Promise<ConvState[]> {
  const rows = await db.all(
    `SELECT c.key, c.channel, c.contact_id, c.tags, c.resolved, c.human_takeover_until,
        (SELECT max(m.sent_at) FROM messages m WHERE m.conversation_key = c.key AND m.role = 'khach') AS last_customer_at,
        (SELECT max(m.sent_at) FROM messages m WHERE m.conversation_key = c.key AND m.role IN ('bot', 'nhan_vien')) AS last_outbound_at
      FROM conversations c
      WHERE c.channel != 'thu' AND c.updated_at >= $1`,
    [since],
  );
  return rows.map((r) => ({
    key: String(r.key),
    channel: String(r.channel),
    contactId: String(r.contact_id),
    tags: parseTags(r.tags),
    resolved: Boolean(r.resolved),
    takeoverUntil: Number(r.human_takeover_until || 0),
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
}): Promise<{ sent: number; failed: number }> {
  const now = o.now ?? Date.now();
  const rules = normalizeDripRules(o.getConfig()?.drip);
  if (!rules.length) return { sent: 0, failed: 0 };

  const sentRows = await o.db.all(
    "SELECT conversation_key, rule_id FROM drip_sent WHERE sent_at IS NOT NULL OR attempts >= $1",
    [MAX_ATTEMPTS],
  );
  const sentSet = new Set<string>(sentRows.map((r) => `${r.conversation_key}|${r.rule_id}`));
  const convs = await loadConvStates(o.db, now - LOOKBACK_MS);
  const due = dueFollowUps(convs, rules, sentSet, now).slice(0, MAX_PER_ROUND);

  const pause = o.pause ?? defaultPause;
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < due.length; i++) {
    if (i > 0) await pause();
    const item = due[i];
    try {
      await o.channels.require(item.channel).send(item.contactId, item.text);
      await o.db.exec(
        `INSERT INTO drip_sent (conversation_key, rule_id, sent_at, attempts, error)
          VALUES ($1, $2, $3, 1, NULL)
          ON CONFLICT(conversation_key, rule_id) DO UPDATE SET sent_at = excluded.sent_at, attempts = drip_sent.attempts + 1, error = NULL`,
        [item.key, item.ruleId, now],
      );
      await o.inbox.recordMessage(item.channel, item.contactId, { role: "bot", text: item.text, source: "drip" });
      sent++;
    } catch (err: any) {
      const msg = String(err?.message || err).slice(0, 500);
      await o.db.exec(
        `INSERT INTO drip_sent (conversation_key, rule_id, sent_at, attempts, error)
          VALUES ($1, $2, NULL, 1, $3)
          ON CONFLICT(conversation_key, rule_id) DO UPDATE SET attempts = drip_sent.attempts + 1, error = excluded.error`,
        [item.key, item.ruleId, msg],
      );
      failed++;
    }
  }

  return { sent, failed };
}
