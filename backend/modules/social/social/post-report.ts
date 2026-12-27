import { postKey } from "../accounts/guard.js";

/** Kết quả của mọi bản còn sống trên Facebook (kể cả bản đã cất khi sửa bài), bản hiện tại đứng sau cùng. */
export const liveResults = (p: Record<string, any>) =>
  [...Object.entries<Record<string, any>>(p.stash?.results ?? {}), ...Object.entries<Record<string, any>>(p.results ?? {})];

interface PostFunnelRow {
  postUrl: string;
  title: string;
  comments: number;
  replied: number;
  dms: number;
  phones: number;
}

interface FunnelPost {
  content?: string;
  results?: Record<string, { status?: string; url?: string }>;
}

const TITLE_MAX = 60;

function titleOf(content: unknown): string {
  return String(content || "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
}

function parseTime(v: unknown): number {
  const t = typeof v === "number" ? v : Date.parse(String(v || ""));
  return Number.isFinite(t) ? t : NaN;
}

function cleanPostUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.searchParams.delete("comment_id");
    u.searchParams.delete("reply_comment_id");
    return u.toString();
  } catch {
    return raw;
  }
}

/**
 * Thống kê phễu theo từng bài đăng: bình luận, đã trả lời, đã nhắn riêng, SĐT thu được.
 * Gom nhóm bằng postKey; bài chưa có bình luận vẫn hiện với số 0.
 */
export function postFunnel(
  posts: FunnelPost[],
  items: Record<string, any>[],
  leads: Record<string, any>[],
  since: number,
): PostFunnelRow[] {
  const byKey = new Map<string, { row: PostFunnelRow; phoneSet: Set<string> }>();

  const ensure = (url: string, title = "") => {
    const clean = String(url || "").trim();
    const key = postKey(clean);
    if (!key) return null;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        row: { postUrl: clean, title, comments: 0, replied: 0, dms: 0, phones: 0 },
        phoneSet: new Set<string>(),
      };
      byKey.set(key, entry);
    } else if (!entry.row.title && title) {
      entry.row.title = title;
    }
    return entry;
  };

  for (const post of posts || []) {
    const title = titleOf(post?.content);
    for (const [, r] of liveResults(post ?? {})) {
      if (r?.status === "ok" && r.url) ensure(r.url, title);
    }
  }

  for (const it of items || []) {
    if (it?.kind !== "comment" || it.fromSelf) continue;
    const t = parseTime(it.createdAt ?? it.at);
    if (Number.isFinite(since) && (!Number.isFinite(t) || t < since)) continue;
    const rawUrl = String(it.postUrl || it.url || "").trim();
    if (!rawUrl) continue;
    const entry = ensure(cleanPostUrl(rawUrl));
    if (!entry) continue;
    entry.row.comments += 1;
    const steps: Array<{ step?: string; status?: string }> = Array.isArray(it.auto?.steps) ? it.auto.steps : [];
    if (steps.some((s) => s?.step === "reply" && s?.status === "ok") || Boolean(it.reply)) {
      entry.row.replied += 1;
    }
    if (steps.some((s) => s?.step === "dm" && s?.status === "ok")) {
      entry.row.dms += 1;
    }
  }

  for (const lead of leads || []) {
    if (lead?.source !== "comment-rule") continue;
    const t = parseTime(lead.at ?? lead.createdAt);
    if (Number.isFinite(since) && (!Number.isFinite(t) || t < since)) continue;
    const phones = Array.isArray(lead.phones)
      ? lead.phones.map((p: unknown) => String(p || "").trim()).filter(Boolean)
      : [];
    if (!phones.length) continue;
    const rawUrl = String(lead.postUrl || "").trim();
    if (!rawUrl) continue;
    const entry = ensure(cleanPostUrl(rawUrl));
    if (!entry) continue;
    for (const ph of phones) entry.phoneSet.add(ph);
  }

  const out: PostFunnelRow[] = [];
  for (const { row, phoneSet } of byKey.values()) {
    row.phones = phoneSet.size;
    out.push(row);
  }
  out.sort((a, b) => b.phones - a.phones || b.comments - a.comments);
  return out;
}
