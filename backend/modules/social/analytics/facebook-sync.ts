import { http } from "../../../infrastructure/http.js";
import { query } from "../../../infrastructure/db.js";
import { assertHasData, PAGE_METRICS, parsePageInsights, parsePosts, redact } from "./facebook-parse.js";
import type { FacebookPage } from "./facebook-pages.js";
import { saveBundle } from "./store.js";

const GRAPH = "https://graph.facebook.com/v27.0/";
const FIRST_RUN_DAYS = 89;   // Graph giới hạn mỗi lần gọi 90 ngày; chừa 1 ngày cho biên
const REFRESH_DAYS = 14;
const POST_FIELDS = "id,message,created_time,permalink_url,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)";
const MAX_POST_PAGES = 2;
const MAX_POST_VIEWS = 25;
/** Token hết hạn / thiếu quyền: thử lại cũng vô ích. */
const FATAL_CODES = new Set([190, 200, 10]);
const INVALID_METRIC = 100;

export type Fetcher = (url: string, params: Record<string, string | number>) => Promise<{ status: number; data: any }>;
const defaultFetcher: Fetcher = (url, params) => http.get(url, { params, timeout: 30_000 });

const graphError = (res: { status: number; data: any }) => res.data?.error ?? (res.status >= 400 ? { code: res.status, message: `HTTP ${res.status}` } : null);

/** Lấy insights cấp Page và bài viết của một Page, lưu vào `an_*`. Mọi lỗi ném ra đã được che token. */
export async function syncFacebook(
  page: FacebookPage,
  { fetcher = defaultFetcher, now = new Date(), firstRun }: { fetcher?: Fetcher; now?: Date; firstRun?: boolean } = {},
): Promise<{ rows: number; warnings: string[] }> {
  const hide = (text: string) => redact(text, [page.token]);
  const fail = (message: string, retryable?: boolean) => Object.assign(new Error(hide(message)), retryable === undefined ? {} : { retryable });
  const get = (url: string, params: Record<string, string | number> = {}) => fetcher(url, { ...params, access_token: page.token });

  try {
    const first = firstRun ?? !(await query(`SELECT 1 FROM an_daily WHERE platform = 'facebook' AND account = $1 LIMIT 1`, [page.id])).rows.length;
    const until = Math.floor(now.getTime() / 1000);
    const since = until - (first ? FIRST_RUN_DAYS : REFRESH_DAYS) * 86400;

    // Từng metric một: lỗi 100 (metric không hợp lệ) chỉ làm mất metric đó, không kéo theo các metric khác.
    const items: { name: string; values?: any[] }[] = [];
    const errors: Record<string, string> = {};
    for (const metric of Object.keys(PAGE_METRICS)) {
      const res = await get(`${GRAPH}${page.id}/insights`, { metric, period: "day", since, until });
      const e = graphError(res);
      if (!e) { items.push(...(res.data?.data ?? [])); continue; }
      if (FATAL_CODES.has(Number(e.code))) throw fail(`Token Facebook hết hạn hoặc thiếu quyền (${e.message})`, false);
      if (Number(e.code) === INVALID_METRIC) { errors[metric] = hide(String(e.message)); continue; }
      throw fail(`Facebook báo lỗi ${e.code}: ${e.message}`);
    }
    const { daily, warnings } = parsePageInsights({ data: items }, errors);
    // Mọi metric đều bị từ chối (ví dụ Page id sai hoặc đã xoá): nêu đúng thông báo của Graph, đừng đổ cho quyền read_insights.
    if (!daily.length && Object.keys(errors).length) {
      throw fail(`Facebook từ chối mọi metric của Page ${page.id}: ${Object.values(errors)[0]}`, false);
    }
    assertHasData(daily);

    // Bài viết: lỗi ở đây chỉ thành cảnh báo, số liệu Page vẫn có giá trị.
    const postsData: any[] = [];
    const seen = new Set<string>();
    let url: string | null = `${GRAPH}${page.id}/posts`;
    let params: Record<string, string | number> = { fields: POST_FIELDS, limit: 50 };
    for (let n = 0; url && n < MAX_POST_PAGES && !seen.has(url); n++) {
      seen.add(url);
      // URL `paging.next` đã mang sẵn access_token: không gắn thêm lần nữa.
      const res: Awaited<ReturnType<typeof fetcher>> = n === 0 ? await get(url, params) : await fetcher(url, {});
      const e = graphError(res);
      if (e) { warnings.push(`Bài viết: ${hide(String(e.message))}`); break; }
      postsData.push(...(res.data?.data ?? []));
      url = res.data?.paging?.next ?? null;
      params = {};
    }

    const views: Record<string, number> = {};
    for (const post of postsData.slice(0, MAX_POST_VIEWS)) {
      const res = await get(`${GRAPH}${post.id}/insights`, { metric: "post_media_view" }).catch(() => null);
      const value = res && !graphError(res) ? res.data?.data?.[0]?.values?.[0]?.value : undefined;
      if (typeof value === "number") views[post.id] = value;
    }

    const takenOn = now.toISOString().slice(0, 10);
    const bundle = { daily, posts: parsePosts({ data: postsData }, takenOn, views), breakdown: [], warnings };
    const { rows } = await saveBundle("facebook", page.id, bundle, { fileName: "Graph API" });
    return { rows, warnings };
  } catch (err) {
    // Lỗi mạng của axios hay đưa nguyên URL (có access_token) vào message.
    const e = err as Error & { retryable?: boolean };
    e.message = hide(e.message);
    throw e;
  }
}
