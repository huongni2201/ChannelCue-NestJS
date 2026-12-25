/** Dạng dữ liệu `GET /api/analytics/tiktok` trả về (khớp `Summary` trong src/analytics/store.ts). */
export interface Summary {
  updatedAt: string | null;
  lastImport: { at: string; ok: boolean; error?: string } | null;
  days: Record<string, string | number>[];
  posts: { id: string; title: string; url: string; postedOn: string; views: number | null; likes: number; comments: number; shares: number }[];
  activity: { day: string; hour: number; value: number }[];
  gender: { key: string; value: number }[];
  territory: { key: string; value: number }[];
}

/** Việc đồng bộ mới nhất: `GET /api/analytics/tiktok/status`. */
export interface SyncStatus {
  task: { id: string; status: string; error: string | null; attempts: number; queuedAt: string; finishedAt: string | null } | null;
}
