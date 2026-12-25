import { query, tx } from "../../../infrastructure/db.js";
import type { ParsedBundle } from "./tiktok-parse.js";

export type Summary = {
  updatedAt: string | null;
  lastImport: { at: string; ok: boolean; error?: string } | null;
  days: Record<string, string | number>[];
  posts: { id: string; title: string; url: string; postedOn: string; views: number | null; likes: number; comments: number; shares: number }[];
  activity: { day: string; hour: number; value: number }[];
  gender: { key: string; value: number }[];
  territory: { key: string; value: number }[];
};

/** Giữ dòng cuối cho mỗi khoá: một câu INSERT … ON CONFLICT không được đụng cùng một dòng hai lần. */
function uniq<T>(rows: T[], key: (r: T) => string): T[] {
  return [...new Map(rows.map((r) => [key(r), r])).values()];
}

/** Ghi cả bundle trong một transaction. Nhập lại cùng ngày thì ghi đè, không nhân đôi. */
export async function saveBundle(platform: string, account: string, bundle: ParsedBundle, info: { fileName: string }): Promise<{ rows: number }> {
  const daily = uniq(bundle.daily, (r) => `${r.day}|${r.metric}`);
  const posts = uniq(bundle.posts, (r) => `${r.id}|${r.takenOn}`);
  const breakdown = uniq(bundle.breakdown, (r) => `${r.takenOn}|${r.kind}|${r.key}`);
  const rows = daily.length + posts.length + breakdown.length;

  await tx(async (c) => {
    if (daily.length) {
      await c.query(
        `INSERT INTO an_daily(platform, account, day, metric, value)
         SELECT $1, $2, value->>'day', value->>'metric', value->>'value' FROM json_each($3) WHERE true
         ON CONFLICT (platform, account, day, metric) DO UPDATE SET value = excluded.value`,
        [platform, account, daily.map((r) => ({ day: r.day, metric: r.metric, value: String(r.value) }))]);
    }
    if (posts.length) {
      await c.query(
        `INSERT INTO an_post_snapshot(platform, account, post_id, taken_on, title, url, posted_on, views, likes, comments, shares)
         SELECT $1, $2, value->>'id', value->>'takenOn', value->>'title', value->>'url', value->>'postedOn',
           value->>'views', value->>'likes', value->>'comments', value->>'shares' FROM json_each($3) WHERE true
         ON CONFLICT (platform, account, post_id, taken_on) DO UPDATE SET
           title = excluded.title, url = excluded.url, posted_on = excluded.posted_on,
           views = CASE WHEN CAST(excluded.views AS integer) < 0 THEN an_post_snapshot.views ELSE excluded.views END, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares`,
        [platform, account, posts.map((r) => ({ id: r.id, takenOn: r.takenOn, title: r.title, url: r.url, postedOn: r.postedOn,
          views: String(r.views), likes: String(r.likes), comments: String(r.comments), shares: String(r.shares) }))]);
    }
    if (breakdown.length) {
      await c.query(
        `INSERT INTO an_breakdown(platform, account, taken_on, kind, key, value)
         SELECT $1, $2, value->>'takenOn', value->>'kind', value->>'key', value->>'value' FROM json_each($3) WHERE true
         ON CONFLICT (platform, account, taken_on, kind, key) DO UPDATE SET value = excluded.value`,
        [platform, account, breakdown.map((r) => ({ takenOn: r.takenOn, kind: r.kind, key: r.key, value: String(r.value) }))]);
    }
    await c.query(`INSERT INTO an_import(platform, account, file_name, rows, ok) VALUES($1, $2, $3, $4, true)`, [platform, account, info.fileName, rows]);
  });
  return { rows };
}

export async function recordFailure(platform: string, account: string, error: string): Promise<void> {
  await query(`INSERT INTO an_import(platform, account, rows, ok, error) VALUES($1, $2, 0, false, $3)`, [platform, account, error]);
}

/** `days` = số ngày gần nhất tính từ ngày có dữ liệu mới nhất (không phải từ hôm nay); 0 = tất cả. `posts` chỉ gồm các bài của lần chụp mới nhất. */
export async function getSummary(platform: string, account: string, days: number): Promise<Summary> {
  const who = [platform, account];
  const span = Math.max(0, Math.trunc(Number(days) || 0));

  const dailyRows = (await query<{ d: string; metric: string; value: string }>(
    `SELECT day AS d, metric, value FROM an_daily
     WHERE platform = $1 AND account = $2
       AND ($3 = 0 OR day > date((SELECT max(day) FROM an_daily WHERE platform = $1 AND account = $2), '-' || $3 || ' days'))
     ORDER BY day, metric`, [...who, span])).rows;
  const byDay = new Map<string, Record<string, string | number>>();
  for (const r of dailyRows) {
    if (!byDay.has(r.d)) byDay.set(r.d, { day: r.d });
    byDay.get(r.d)![r.metric] = Number(r.value);
  }

  const posts = (await query(
    `SELECT post_id, title, url, posted_on, views, likes, comments, shares
       FROM an_post_snapshot
       WHERE platform = $1 AND account = $2
         AND taken_on = (SELECT max(taken_on) FROM an_post_snapshot WHERE platform = $1 AND account = $2)
     ORDER BY views DESC, post_id`, who)).rows.map((r) => ({
    id: r.post_id, title: r.title, url: r.url, postedOn: r.posted_on,
    views: Number(r.views) < 0 ? null : Number(r.views), likes: Number(r.likes), comments: Number(r.comments), shares: Number(r.shares),
  }));

  const latestOf = async (kind: string) => (await query<{ key: string; value: string }>(
    `SELECT key, value FROM an_breakdown
     WHERE platform = $1 AND account = $2 AND kind = $3
       AND taken_on = (SELECT max(taken_on) FROM an_breakdown WHERE platform = $1 AND account = $2 AND kind = $3)
     ORDER BY key`, [...who, kind])).rows.map((r) => ({ key: r.key, value: Number(r.value) }));
  const activity = (await latestOf("active_hour")).map((r) => ({ day: r.key.slice(0, 10), hour: Number(r.key.slice(11)), value: r.value }));

  const importQuery = (onlyOk: boolean) => query<{ ok: number; error: string | null; at: string }>(
    `SELECT ok, error, imported_at AS at FROM an_import WHERE platform = $1 AND account = $2 ${onlyOk ? "AND ok" : ""} ORDER BY imported_at DESC, id DESC LIMIT 1`, who);
  const last = (await importQuery(false)).rows[0];
  const lastOk = last?.ok ? last : (await importQuery(true)).rows[0];

  return {
    updatedAt: lastOk ? new Date(lastOk.at).toISOString() : null,
    lastImport: last ? { at: new Date(last.at).toISOString(), ok: Boolean(last.ok), ...(last.error ? { error: last.error } : {}) } : null,
    days: [...byDay.values()], posts, activity, gender: await latestOf("gender"), territory: await latestOf("territory"),
  };
}
