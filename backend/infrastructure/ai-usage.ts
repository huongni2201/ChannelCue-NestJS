import { query } from "./db.js";

const KEEP_MS = 400 * 86400_000;   // hơn một năm để còn so cùng kỳ
let prunedDay = "";
export type UsageUnit = "tokens" | "api_calls" | "browser_tasks";
export async function recordAiUsage(source: string, provider: string, model: string, unit: UsageUnit, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) return;
  // Accounting failure must never cause a successful external operation to be retried.
  try {
    await query("INSERT INTO ai_usage_events(at, source, provider, model, unit, quantity) VALUES ($1,$2,$3,$4,$5,$6)",
      [Date.now(), source, provider, model, unit, quantity]);
    const today = new Date().toDateString();
    if (prunedDay !== today) {
      await query("DELETE FROM ai_usage_events WHERE at < $1", [Date.now() - KEEP_MS]);
      prunedDay = today;
    }
  } catch { /* DB unavailable: leave operation result intact */ }
}

export async function aiUsageReport(days: number) {
  const since = Date.now() - days * 86400_000;
  const totals = (await query("SELECT source, provider, model, unit, sum(quantity) AS quantity, count(*) AS events FROM ai_usage_events WHERE at >= $1 GROUP BY source, provider, model, unit ORDER BY source, provider, model, unit", [since])).rows;
  const daily = (await query("SELECT date(at / 1000, 'unixepoch', 'localtime') AS day, unit, sum(quantity) AS quantity FROM ai_usage_events WHERE at >= $1 GROUP BY day, unit ORDER BY day DESC", [since])).rows;
  return { since, totals, daily };
}

export const USAGE_UNITS = ["tokens", "api_calls", "browser_tasks"] as const;
export function parseUsageBudget(value: unknown): Record<UsageUnit, number> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const result = { tokens: 0, api_calls: 0, browser_tasks: 0 };
  for (const unit of USAGE_UNITS) {
    const n = data[unit];
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return null;
    result[unit] = n;
  }
  return result;
}
export async function todayAiUsage() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const rows = (await query("SELECT unit, sum(quantity) AS quantity FROM ai_usage_events WHERE at >= $1 GROUP BY unit", [start.getTime()])).rows;
  return Object.fromEntries(USAGE_UNITS.map(unit => [unit, Number(rows.find(row => row.unit === unit)?.quantity ?? 0)])) as Record<UsageUnit, number>;
}

export interface UsageRate { provider: string; model: string; unit: UsageUnit; vnd: number }
export function parseUsageRates(value: unknown): UsageRate[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const rates: UsageRate[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const { provider, model, unit, vnd } = entry as Record<string, unknown>;
    if (typeof provider !== "string" || !provider.trim() || provider.length > 100 || typeof model !== "string" || model.length > 100
      || !USAGE_UNITS.some(item => item === unit) || typeof vnd !== "number" || !Number.isFinite(vnd) || vnd < 0 || vnd > 1e9) return null;
    if (rates.some(rate => rate.provider === provider && rate.model === model)) return null;
    rates.push({ provider, model, unit: unit as UsageUnit, vnd });
  }
  return rates;
}
