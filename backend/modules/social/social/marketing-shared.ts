import fs from "node:fs";
import path from "node:path";
import { getDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { enqueueTask } from "./publisher.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";

export type GroupDestination = {id: string; name?: string; url?: string};

export type GroupJob = {
  id: string; kind: "search" | "scan"; accountId: string; q: string; status: string; at: string;
  items: Record<string, unknown>[]; groups?: string[]; progress?: number; error?: string; errors?: string[];
};

export type RotationEntry = {
  at: string; variant: number; text: string; ai?: string; note?: string; status?: string;
  url?: string; error?: string; postUrl?: string; shot?: string; engaged?: object;
};

/**
 * Marketing tools for Facebook groups. Everything that touches the browser goes
 * through the shared publisher queue (one browser action at a time).
 *  - rotations: post one message (≤4 variants + spintax) to many groups, one
 *    group per step with a random gap, skipping groups that hold posts for approval
 *  - radars: watch posts, let AI pick real buyers among new comments → leads
 *  - bumps: comment on your own post at set times (delete the previous bump)
 *  - group search + keyword scan of group feeds
 */

export const headless = () => getDb().settings.browserHeadless !== false;

export const running = new Set();

export function db() {
  const d = getDb();
  d.rotations ||= [];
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

export function toMedia(url: string) {
  const file = path.join(MEDIA_DIR, path.basename(String(url)));
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = ext === "mp4" ? "video/mp4" : `image/${ext === "jpg" ? "jpeg" : ext || "png"}`;
  return { name: path.basename(file), type, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString("base64")}` };
}
