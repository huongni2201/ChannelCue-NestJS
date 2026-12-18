import { render } from "../../../infrastructure/spin.js";
import { postKey } from "../accounts/guard.js";
import { normPhones } from "./leads.js";

// Hàm thuần so khớp bình luận Facebook với luật từ khóa / ẩn SĐT.

const DAY_MS = 24 * 3600_000;

export interface CommentRule {
  id: string;
  accountId: string;
  actAs: string;        // actAs = pageId, "" = trang cá nhân
  keywords: string[];
  replies: string[];
  dm: string;           // replies là mẫu spin, chọn ngẫu nhiên một
  hidePhone: boolean;
  postUrls: string[];   // rỗng = mọi bài được quét
  mode: "dry" | "live";
  active: boolean;
  createdAt: string;
}

export interface CommentItem {
  key: string;
  accountId: string;
  author: string;
  text: string;
  url: string;
  postUrl: string;
  createdAt: string;
  fromSelf?: boolean;
}

export interface CommentAction {
  ruleId: string;
  reply: string;
  dm: string;
  hide: boolean;
  phones: string[];
  dryRun: boolean;
}

function fold(s: unknown): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Khớp nguyên từ không phân biệt hoa thường và dấu tiếng Việt. */
export function matchKeyword(text: string, keyword: string): boolean {
  const kw = fold(keyword).trim();
  if (!kw) return false;
  const hay = fold(text);
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(kw)}($|[^\\p{L}\\p{N}])`, "u").test(hay);
}

/** Duyệt luật theo thứ tự, trả hành động của luật đầu tiên khớp bình luận. */
export function matchRule(
  rules: CommentRule[],
  item: CommentItem,
  recent: { ruleId: string; author: string; postUrl: string; at: string }[],
  now = Date.now(),
  rng: () => number = Math.random,
): CommentAction | null {
  if (!item || item.fromSelf) return null;

  const itemPostKey = postKey(item.postUrl);
  const itemAt = Date.parse(item.createdAt);
  const itemAuthor = String(item.author || "").trim().toLowerCase();
  const phones = normPhones(item.text);
  const history = Array.isArray(recent) ? recent : [];

  for (const rule of rules || []) {
    if (!rule.active) continue;
    if (rule.accountId !== item.accountId) continue;

    if (rule.postUrls?.length) {
      if (!itemPostKey || !rule.postUrls.some((u) => postKey(u) === itemPostKey)) continue;
    }

    const ruleAt = Date.parse(rule.createdAt);
    if (Number.isFinite(ruleAt) && (!Number.isFinite(itemAt) || itemAt < ruleAt)) continue;

    const kwMatched = (rule.keywords || []).some((k) => matchKeyword(item.text, k));
    const hide = Boolean(rule.hidePhone && phones.length > 0);
    if (!kwMatched && !hide) continue;

    const dup = history.some((r) => {
      if (r.ruleId !== rule.id) return false;
      if (String(r.author || "").trim().toLowerCase() !== itemAuthor) return false;
      if (postKey(r.postUrl) !== itemPostKey) return false;
      const at = Date.parse(r.at);
      return Number.isFinite(at) && now - at < DAY_MS;
    });
    if (dup) continue;

    const replies = (rule.replies || []).filter((r) => String(r || "").trim());
    let reply = "";
    if (kwMatched && replies.length > 0) {
      const idx = Math.max(0, Math.min(replies.length - 1, Math.floor(rng() * replies.length)));
      reply = render(replies[idx], { author: item.author }, { rng });
    }
    const dm = kwMatched ? String(rule.dm || "") : "";
    const dryRun = rule.mode !== "live";
    return { ruleId: rule.id, reply, dm, hide, phones, dryRun };
  }

  return null;
}
