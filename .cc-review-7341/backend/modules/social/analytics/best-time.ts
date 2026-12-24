import { getSummary } from "./store.js";

export const DEFAULT_HOURS = [11, 19, 21];

const MIN_LEAD_MS = 15 * 60_000;

export function bestHours(activity: { hour: number; value: number }[], n = 3): number[] {
  const count = Math.max(1, Math.trunc(Number(n) || 3));
  const totals = new Map<number, number>();
  for (const row of activity || []) {
    const h = Math.trunc(Number(row?.hour));
    const v = Number(row?.value);
    if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isFinite(v) || v <= 0) continue;
    totals.set(h, (totals.get(h) || 0) + v);
  }
  if (!totals.size) return [...DEFAULT_HOURS];
  return [...totals.entries()]
    .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
    .slice(0, count)
    .map(([h]) => h)
    .sort((a, b) => a - b);
}

export function nextSlot(hours: number[], now: Date): Date {
  const sorted = [...new Set((hours || []).map((h) => Math.trunc(Number(h))).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))]
    .sort((a, b) => a - b);
  const list = sorted.length ? sorted : DEFAULT_HOURS;
  const minMs = now.getTime() + MIN_LEAD_MS;
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    for (const h of list) {
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, 0, 0, 0);
      if (candidate.getTime() >= minMs) return candidate;
    }
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, list[0], 0, 0, 0);
}

export async function bestTime(platform: string, account: string): Promise<{ hours: number[]; source: "data" | "default" }> {
  const p = String(platform || "").trim();
  const a = String(account || "").trim();
  if (!p || !a) return { hours: [...DEFAULT_HOURS], source: "default" };
  try {
    const summary = await getSummary(p, a, 28);
    const hasPositive = (summary.activity || []).some((row) => {
      const h = Math.trunc(Number(row?.hour));
      const v = Number(row?.value);
      return Number.isInteger(h) && h >= 0 && h <= 23 && Number.isFinite(v) && v > 0;
    });
    if (!hasPositive) return { hours: [...DEFAULT_HOURS], source: "default" };
    return { hours: bestHours(summary.activity), source: "data" };
  } catch {
    return { hours: [...DEFAULT_HOURS], source: "default" };
  }
}
