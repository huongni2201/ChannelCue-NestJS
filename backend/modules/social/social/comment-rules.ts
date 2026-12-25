import { render } from "../../../infrastructure/spin.js";
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { id, nowIso, splitLines } from "../../../infrastructure/util.js";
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
  backlog?: boolean;    // có sẵn từ lần quét đầu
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
  if (!item || item.fromSelf || item.backlog) return null;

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

function splitKeywords(v: unknown): string[] {
  return (Array.isArray(v) ? v : String(v || "").split(/[,\n]+/))
    .map((x) => String(x || "").trim())
    .filter(Boolean);
}

/** Chuẩn hoá và kiểm tra hợp lệ một luật xử lý bình luận. */
export function normalizeRule(input: Record<string, unknown>, now?: string): CommentRule {
  const src = input && typeof input === "object" ? input : {};
  const accountId = String(src.accountId || "").trim();
  if (!accountId) throw new Error("thiếu tài khoản");
  const keywords = splitKeywords(src.keywords);
  const replies = splitLines(src.replies);
  const dm = String(src.dm ?? "").trim();
  const hidePhone = Boolean(src.hidePhone);
  if (!keywords.length && !hidePhone) throw new Error("cần ít nhất 1 từ khoá hoặc bật ẩn SĐT");
  if (keywords.length && !replies.length && !dm) throw new Error("cần câu trả lời hoặc tin nhắn riêng");
  if (dm.length > 1000) throw new Error("tin nhắn riêng tối đa 1000 ký tự");
  const createdAt = typeof src.createdAt === "string" && src.createdAt.trim() ? src.createdAt.trim() : (now || nowIso());
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : id("crule"),
    accountId,
    actAs: String(src.actAs || "").trim(),
    keywords,
    replies,
    dm,
    hidePhone,
    postUrls: splitLines(src.postUrls),
    mode: src.mode === "live" ? "live" : "dry",
    active: src.active === undefined ? true : Boolean(src.active),
    createdAt,
  };
}

function db() {
  const d = getDb();
  d.commentRules ||= [];
  return d;
}

export function listRules(): CommentRule[] {
  return [...(db().commentRules as CommentRule[])];
}

export function saveRule(input: Record<string, unknown>): CommentRule {
  const d = db();
  const rawId = typeof input?.id === "string" ? input.id.trim() : "";
  const existing = rawId ? (d.commentRules as CommentRule[]).find((r) => r.id === rawId) : undefined;
  const merged = existing
    ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt }
    : { ...input };
  const rule = normalizeRule(merged);
  if (!(d.accounts || []).some((a: { id: string }) => a.id === rule.accountId)) {
    throw new Error("không tìm thấy tài khoản");
  }
  if (existing) Object.assign(existing, rule);
  else d.commentRules.unshift(rule);
  saveDb();
  return rule;
}

export function deleteRule(ruleId: string): { ok: true } {
  const d = db();
  const before = d.commentRules.length;
  d.commentRules = (d.commentRules as CommentRule[]).filter((r) => r.id !== ruleId);
  if (d.commentRules.length !== before) saveDb();
  return { ok: true };
}

export function hasActiveRules(accountId: string): boolean {
  return (db().commentRules as CommentRule[]).some((r) => r.active && r.accountId === accountId);
}
