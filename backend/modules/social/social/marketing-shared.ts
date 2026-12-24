import { getDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { enqueueTask } from "./publisher.js";

export type GroupDestination = {id: string; name?: string; url?: string};

export type GroupJob = {
  id: string; kind: "search" | "scan"; accountId: string; q: string; status: string; at: string;
  items: Record<string, unknown>[]; groups?: string[]; progress?: number; error?: string; errors?: string[];
};

/**
 * Marketing tools for Facebook groups. Everything that touches the browser goes
 * through the shared publisher queue (one browser action at a time).
 *  - radars: watch posts, let AI pick real buyers among new comments → leads
 *  - bumps: comment on your own post at set times (delete the previous bump)
 *  - group search + keyword scan of group feeds
 */

export const headless = () => getDb().settings.browserHeadless !== false;

export const running = new Set();

export function db() {
  const d = getDb();
  d.radars ||= [];
  d.leads ||= [];
  d.bumps ||= [];
  d.groupScans ||= [];
  return d;
}

export const account = (aid: string) => getDb().accounts.find((a) => a.id === aid);

export const num = (v: unknown, def: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def; };

export const pushHist = (o: Record<string, any>, entry: Record<string, any>, max = 200) => { o.history = [{ at: nowIso(), ...entry }, ...(o.history || [])].slice(0, max); };

export function queueOnce(key: string, fn: () => Promise<unknown>, accountId?: string) {
  if (running.has(key)) return { queued: true, already: true };
  running.add(key);
  enqueueTask(() => fn().catch((err) => log("error", `[marketing] ${key}: ${err.message}`)).finally(() => running.delete(key)), accountId);
  return { queued: true };
}
