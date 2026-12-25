export interface Account {
  id: string;
  platform: string;
  label: string;
  status?: "ok" | "bad" | "blocked" | "unknown";
  profileName?: string;
  picture?: string;
  pageCount?: number;
  groupCount?: number;
  statusText?: string;
  health?: { status: "ok" | "expired" | "checkpoint" | "resting" | "error"; note: string; checkedAt: string; nextAt: string } | null;
  note?: string;
  proxy?: string;
  cookieNames?: string[];
  lastUsedAt?: string;
}

export interface Job {
  id: string; name: string; platform: string; opId: string; accountIds: string[]; running?: boolean; lastRunAt?: string;
  lastResult?: { ok: number; fail: number; total: number }; schedule?: { type: string; everySec?: number };
}
export interface OpParam { name: string; label?: string; type?: string; required?: boolean; example?: string; default?: string }
export interface Operation { id: string; label?: string; category?: string; method?: string; referenceOnly?: boolean; referenceReason?: string; captureNeeded?: boolean; notes?: string; params?: OpParam[] }

/** Shape of GET /api/state (only the fields the app reads). */
export interface AppState {
  settings: Record<string, any>;
  platforms: { platform: string; label: string; requiredCookies?: string[] }[];
  accounts: Account[];
  jobs: Job[];
  stats: { total: number; ok: number; fail: number; recent: unknown[] };
  bridge: { pending: number; dispatched: number; queued: number };
  agyReady?: boolean;
  logs: { id: string; at: string; level: string; scope?: string; message: string; meta?: unknown }[];
  posts: unknown[];
}

/** GET /api/ops: operations per platform. */
export type Packs = Record<string, { ops: Operation[] }>;

export type CareMode = "manual" | "review" | "automatic";
