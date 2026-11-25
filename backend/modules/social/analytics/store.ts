import { query, tx } from "../../../infrastructure/db.js";
import type { ParsedBundle } from "./tiktok-parse.js";

export type Summary = {
  updatedAt: string | null;
  lastImport: { at: string; ok: boolean; error?: string } | null;
  days: Record<string, string | number>[];
  posts: { id: string; title: string; url: string; postedOn: string; views: number; likes: number; comments: number; shares: number }[];
  activity: { day: string; hour: number; value: number }[];
  gender: { key: string; value: number }[];
  territory: { key: string; value: number }[];
};

const DAY = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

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
         SELECT $1, $2, d, m, v FROM unnest($3::date[], $4::text[], $5::bigint[]) AS t(d, m, v)
         ON CONFLICT (platform, account, day, metric) DO UPDATE SET value = EXCLUDED.value`,
        [platform, account, daily.map((r) => r.day), daily.map((r) => r.metric), daily.map((r) => String(r.value))]);
    }
    if (posts.length) {
      await c.query(
        `INSERT INTO an_post_snapshot(platform, account, post_id, taken_on, title, url, posted_on, views, likes, comments, shares)
         SELECT $1, $2, id, taken, title, url, posted, views, likes, comments, shares
         FROM unnest($3::text[], $4::date[], $5::text[], $6::text[], $7::date[], $8::bigint[], $9::bigint[], $10::bigint[], $11::bigint[])
           AS t(id, taken, title, url, posted, views, likes, comments, shares)
         ON CONFLICT (platform, account, post_id, taken_on) DO UPDATE SET
           title = EXCLUDED.title, url = EXCLUDED.url, posted_on = EXCLUDED.posted_on,
           views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares`,
        [platform, account, posts.map((r) => r.id), posts.map((r) => r.takenOn), posts.map((r) => r.title), posts.map((r) => r.url),
          posts.map((r) => r.postedOn), posts.map((r) => String(r.views)), posts.map((r) => String(r.likes)),
          posts.map((r) => String(r.comments)), posts.map((r) => String(r.shares))]);
    }
    if (breakdown.length) {
      await c.query(
        `INSERT INTO an_breakdown(platform, account, taken_on, kind, key, value)
         SELECT $1, $2, taken, kind, key, value FROM unnest($3::date[], $4::text[], $5::text[], $6::numeric[]) AS t(taken, kind, key, value)
         ON CONFLICT (platform, account, taken_on, kind, key) DO UPDATE SET value = EXCLUDED.value`,
        [platform, account, breakdown.map((r) => r.takenOn), breakdown.map((r) => r.kind), breakdown.map((r) => r.key), breakdown.map((r) => String(r.value))]);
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
    `SELECT ${DAY("day")} AS d, metric, value FROM an_daily
     WHERE platform = $1 AND account = $2
       AND ($3::int = 0 OR day > (SELECT max(day) FROM an_daily WHERE platform = $1 AND account = $2) - $3::int)
     ORDER BY day, metric`, [...who, span])).rows;
  const byDay = new Map<string, Record<string, string | number>>();
  for (const r of dailyRows) {
    if (!byDay.has(r.d)) byDay.set(r.d, { day: r.d });
    byDay.get(r.d)![r.metric] = Number(r.value);
  }

  const posts = (await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (post_id) post_id, title, url, ${DAY("posted_on")} AS posted_on, views, likes, comments, shares
       FROM an_post_snapshot
       WHERE platform = $1 AND account = $2
         AND taken_on = (SELECT max(taken_on) FROM an_post_snapshot WHERE platform = $1 AND account = $2)
       ORDER BY post_id, taken_on DESC) latest
     ORDER BY views DESC, post_id`, who)).rows.map((r) => ({
    id: r.post_id, title: r.title, url: r.url, postedOn: r.posted_on,
    views: Number(r.views), likes: Number(r.likes), comments: Number(r.comments), shares: Number(r.shares),
  }));

  const latestOf = async (kind: string) => (await query<{ key: string; value: string }>(
    `SELECT key, value FROM an_breakdown
     WHERE platform = $1 AND account = $2 AND kind = $3
       AND taken_on = (SELECT max(taken_on) FROM an_breakdown WHERE platform = $1 AND account = $2 AND kind = $3)
     ORDER BY key`, [...who, kind])).rows.map((r) => ({ key: r.key, value: Number(r.value) }));
  const activity = (await latestOf("active_hour")).map((r) => ({ day: r.key.slice(0, 10), hour: Number(r.key.slice(11)), value: r.value }));

  const importQuery = (onlyOk: boolean) => query<{ ok: boolean; error: string | null; at: Date }>(
    `SELECT ok, error, imported_at AS at FROM an_import WHERE platform = $1 AND account = $2 ${onlyOk ? "AND ok" : ""} ORDER BY imported_at DESC, id DESC LIMIT 1`, who);
  const last = (await importQuery(false)).rows[0];
  const lastOk = last?.ok ? last : (await importQuery(true)).rows[0];

  return {
    updatedAt: lastOk ? lastOk.at.toISOString() : null,
    lastImport: last ? { at: last.at.toISOString(), ok: last.ok, ...(last.error ? { error: last.error } : {}) } : null,
    days: [...byDay.values()], posts, activity, gender: await latestOf("gender"), territory: await latestOf("territory"),
  };
}
