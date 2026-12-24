import { getDb, saveDb } from "../../../infrastructure/store.js";

/**
 * Autonomous agent chạy qua AI trình duyệt (webchat/run.ts).
 * Mô hình trả JSON: {"thought", "tool", "args"} hoặc {"thought", "final"}.
 *
 * Hard guardrails live here, not in the prompt: daily caps on posts,
 * comments, images and videos, a max step count, and a global kill switch.
 */
export const MAX_STEPS = 16;

const DEFAULT_LIMITS = { creditsPerDay: 300, postsPerDay: 6, commentsPerDay: 20, videosPerDay: 2, imagesPerDay: 10 };

export const stopFlags = new Set();

export function db() {
  const d = getDb();
  d.agentRuns ||= [];
  d.agentTasks ||= [];
  d.agentUsage ||= {};
  d.settings.agent ||= {};
  return d;
}

export function agentSettings() {
  const a = db().settings.agent;
  return {
    enabled: a.enabled !== false,
    limits: { ...DEFAULT_LIMITS, ...(a.limits || {}) },
    brief: a.brief || "",
    // Chưa ai chỉnh thì theo chế độ chăm sóc (mặc định "duyet"): chỉ "tu-dong" mới được làm thẳng.
    requireApproval: a.requireApproval === undefined ? getDb().settings.careMode !== "tu-dong" : !!a.requireApproval,
  };
}

export function applyAgentSettings(patch: Record<string, any>) {
  const a = db().settings.agent;
  if (patch.enabled !== undefined) a.enabled = !!patch.enabled;
  if (patch.requireApproval !== undefined) a.requireApproval = !!patch.requireApproval;
  if (patch.brief !== undefined) a.brief = String(patch.brief).slice(0, 4000);
  if (patch.limits) {
    a.limits = { ...(a.limits || {}) };
    for (const k of Object.keys(DEFAULT_LIMITS)) if (patch.limits[k] !== undefined) a.limits[k] = Math.max(0, Number(patch.limits[k]) || 0);
  }
  saveDb();
  if (a.enabled === false) for (const r of db().agentRuns) if (r.status === "running") stopFlags.add(r.id);
}

const today = () => new Date().toLocaleDateString("sv-SE");

export function usage() {
  const d = db();
  for (const k of Object.keys(d.agentUsage)) if (k < new Date(Date.now() - 14 * 864e5).toLocaleDateString("sv-SE")) delete d.agentUsage[k];
  return (d.agentUsage[today()] ||= { credits: 0, posts: 0, comments: 0, videos: 0, images: 0 });
}

export function guard(kind: string | null, n: number, cost = 0) {
  const u = usage(), L = agentSettings().limits;
  const limits: Record<string, number> = { posts: L.postsPerDay, comments: L.commentsPerDay, videos: L.videosPerDay, images: L.imagesPerDay };
  const cap = kind ? limits[kind] : undefined;
  if (kind && cap !== undefined && u[kind] + n > cap) throw new Error(`vượt giới hạn hôm nay: ${kind} ${u[kind]}/${cap}`);
  if (cost && u.credits + cost > L.creditsPerDay) throw new Error(`vượt trần credit hôm nay: đã dùng ${u.credits}/${L.creditsPerDay}, việc này cần ~${cost}`);
}

export function spend(run: Record<string, any>, credits: number, kind: string | null, n = 0) {
  const u = usage();
  u.credits += credits;
  if (kind) u[kind] += n;
  run.credits = (run.credits || 0) + credits;
  saveDb();
}

/** Shared caps for manual actions outside an agent run (e.g. inbox replies). */
export function checkQuota(kind: string | null, n = 1, cost = 0) {
  if (!agentSettings().enabled) throw new Error("agent đang tắt (công tắc khẩn) — không gửi được");
  guard(kind, n, cost);
}

export function useQuota(kind: string | null, n = 1, credits = 0) {
  const u = usage();
  u.credits += credits;
  if (kind) u[kind] += n;
  saveDb();
}
