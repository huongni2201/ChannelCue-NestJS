// Graph API (insights + posts của Page) → ParsedBundle. Thuần hàm, không IO.
import type { ParsedBundle } from "./tiktok-parse.js";

/** Tên metric Graph → tên lưu trong an_daily.metric. Đây là chỗ duy nhất sửa khi Meta đổi/gỡ metric. */
export const PAGE_METRICS: Record<string, string> = {
  page_media_view: "views",                      // thay page_impressions
  page_total_media_view_unique: "reach",         // thay page_impressions_unique
  page_post_engagements: "engagements",
  page_follows: "followers",
  page_daily_follows_unique: "follows_new",
  page_daily_unfollows_unique: "follows_lost",
  page_video_views: "video_views",
};

type GraphInsights = { data?: { name: string; values?: { value: unknown; end_time?: string }[] }[] };
type GraphPost = {
  id: string; message?: string; created_time?: string; permalink_url?: string;
  shares?: { count?: number }; reactions?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } };
};

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Graph ghi múi giờ kiểu `+0000` (không có dấu hai chấm); chuẩn hoá để Date.parse chắc chắn đọc được. */
const parseTime = (t: string) => Date.parse(t.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

/**
 * `end_time` của số liệu theo ngày là cuối ngày (08:00 UTC = 0h giờ Thái Bình Dương), nên ngày của giá trị là ngày (UTC) của `end_time` trừ 1 ngày.
 * `errors` = lỗi theo từng metric (tên Graph → thông báo): bỏ metric đó, ghi cảnh báo, giữ phần còn lại.
 */
export function parsePageInsights(response: GraphInsights, errors: Record<string, string> = {}): { daily: ParsedBundle["daily"]; warnings: string[] } {
  const daily: ParsedBundle["daily"] = [];
  const warnings = Object.entries(errors).map(([metric, message]) => `Metric ${metric}: ${message}`);
  for (const m of response?.data ?? []) {
    const metric = PAGE_METRICS[m.name];
    if (!metric) { warnings.push(`Bỏ qua metric lạ: ${m.name}`); continue; }
    for (const v of m.values ?? []) {
      const end = v.end_time ? parseTime(v.end_time) : NaN;
      if (typeof v.value !== "number" || !Number.isFinite(end)) continue;
      daily.push({ day: isoDay(end - DAY_MS), metric, value: v.value });
    }
  }
  return { daily, warnings };
}

/** `views` = lượt xem từng bài (post_media_view) theo id bài; bài không đo được là -1 ("chưa đo"), không phải 0. */
export function parsePosts(response: { data?: GraphPost[] }, takenOn: string, views: Record<string, number>): ParsedBundle["posts"] {
  return (response?.data ?? []).map((p) => ({
    id: p.id,
    title: String(p.message ?? "").slice(0, 200),
    url: p.permalink_url ?? "",
    postedOn: p.created_time ? isoDay(parseTime(p.created_time)) : takenOn,
    takenOn,
    views: views[p.id] ?? -1,
    likes: p.reactions?.summary?.total_count ?? 0,
    comments: p.comments?.summary?.total_count ?? 0,
    shares: p.shares?.count ?? 0,
  }));
}

/** Graph trả rỗng cho mọi metric khi token thiếu `read_insights` hoặc Page dưới 100 lượt thích: phải báo lỗi, không lưu như thành công. */
export function assertHasData(daily: ParsedBundle["daily"]): void {
  if (!daily.length) {
    throw Object.assign(
      new Error("Facebook không trả số liệu nào. Token cần quyền read_insights và pages_read_engagement, và Page cần từ 100 lượt thích."),
      { retryable: false });
  }
}

/** Che token trong thông báo lỗi (Graph và axios hay đưa nguyên URL có `access_token=` vào message). */
export function redact(text: string, secrets: string[] = []): string {
  let out = String(text ?? "").replace(/access_token=[^&\s"')]+/gi, "access_token=[đã ẩn]");
  for (const secret of secrets) if (secret && secret.length >= 8) out = out.split(secret).join("[đã ẩn]");
  return out;
}
