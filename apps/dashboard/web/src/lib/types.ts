export interface Account {
  id: string;
  platform: string;
  label: string;
  status?: "ok" | "bad" | "blocked" | "unknown";
  profileName?: string;
  picture?: string;
  pageCount?: number;
  groupCount?: number;
}

/** Shape of GET /api/state (only the fields the app reads). */
export interface AppState {
  settings: Record<string, any>;
  platforms: { platform: string; label: string }[];
  accounts: Account[];
  jobs: unknown[];
  stats: { total: number; ok: number; fail: number; recent: unknown[] };
  bridge: { pending: number; dispatched: number; queued: number };
  logs: { id: string; at: string; level: string; message: string }[];
  posts: unknown[];
}

/** GET /api/ops: operations per platform. */
export type Packs = Record<string, { ops: unknown[] }>;

export type CareMode = "tay" | "duyet" | "tu-dong";
