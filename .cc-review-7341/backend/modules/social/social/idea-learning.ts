/** Kết quả bài đã đăng theo loại ý tưởng. Chỉ gợi ý, không tự đổi tỷ lệ. */
import { getDb } from "../../../infrastructure/store.js";
import { postKey } from "../accounts/guard.js";
import { postFunnel } from "./post-report.js";
import { listIdeas, CATEGORY_KEYS, type IdeaCategory } from "./ideas.js";

const MIN_POSTS = 5;
export interface CategoryResult { category: IdeaCategory; posts: number; comments: number; phones: number }

export function categoryResults(since: number): CategoryResult[] {
  const db = getDb();
  const category = new Map(listIdeas().map((i) => [i.id, i.category]));
  const rows = new Map(postFunnel(db.posts || [], db.inbox || [], db.leads || [], since).map((r) => [postKey(r.postUrl), r]));
  const totals = new Map<IdeaCategory, CategoryResult>();
  for (const post of db.posts || []) {
    const kind = category.get(post.ideaId);
    if (!kind || !(Date.parse(post.publishedAt || post.scheduledAt || "") >= since)) continue;
    const keys = new Set(Object.values((post.results || {}) as Record<string, { status?: string; url?: string }>)
      .filter((r) => r.status === "ok" && r.url).map((r) => postKey(r.url!)));
    if (!keys.size) continue;
    const total = totals.get(kind) || { category: kind, posts: 0, comments: 0, phones: 0 };
    total.posts++;
    for (const key of keys) {
      total.comments += rows.get(key)?.comments || 0;
      total.phones += rows.get(key)?.phones || 0;
    }
    totals.set(kind, total);
  }
  return CATEGORY_KEYS.flatMap((k) => totals.get(k) ?? []);
}

export function learningNote(rows: CategoryResult[]): string {
  const posts = rows.reduce((n, r) => n + r.posts, 0);
  if (posts < MIN_POSTS) return "";
  return [`Kết quả 30 ngày (${posts} bài), tham khảo khi chọn góc viết, vẫn giữ tỷ lệ loại bài:`,
    ...rows.map((r) => `- ${r.category}: ${r.posts} bài, ${r.comments} bình luận, ${r.phones} SĐT`)].join("\n");
}
