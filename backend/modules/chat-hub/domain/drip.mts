// Phễu nhắc lại khách im lặng theo thẻ (drip follow-up).

const MIN_MINUTES = 30;
const MAX_MINUTES = 4320;
const FB_WINDOW_MS = 24 * 3600e3;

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
