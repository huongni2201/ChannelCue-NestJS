import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { checkAccount, recordAction } from "../accounts/guard.js";
import { askWebChat, resolveTextPurpose } from "../ai/webchat/run.js";
import { emit } from "../ai/studio.js";
import * as tasks from "../queue/tasks.js";
import { readTimelinePosts } from "./browser.js";

export const MAX_COMPETITORS = 20;
const MAX_POSTS_KEPT = 40;
const SCAN_POST_LIMIT = 10;
const HISTORY_WINDOW = 20;
const MIN_HISTORY_FOR_OUTLIER = 5;
const SCAN_INTERVAL_MS = 24 * 3_600_000;
const SCAN_JITTER_MS = 2 * 3_600_000;
const TICK_MS = 30 * 60_000;

export interface CompetitorPost {
  url: string;
  text: string;
  reactions: number | null;
  seenAt: string;
}

export interface Competitor {
  id: string;
  url: string;
  label: string;
  accountId: string;
  posts: CompetitorPost[];
  lastScanAt: string | null;
  nextAt: string | null;
}

export function parseCount(s: string): number | null {
  const raw = String(s || "").trim();
  if (!raw) return null;
  const m = raw.match(/(\d+(?:[.,]\d+)*)\s*(triệu|tr|nghìn|ngàn|tỷ|ty|[kmbn])?(?![\p{L}\d])/iu);
  if (!m) return null;
  const numStr = m[1];
  const unit = (m[2] || "").toLowerCase();
  let mult = 1;
  if (unit === "k" || unit === "n" || unit === "nghìn" || unit === "ngàn") mult = 1_000;
  else if (unit === "m" || unit === "tr" || unit === "triệu") mult = 1_000_000;
  else if (unit === "b" || unit === "tỷ" || unit === "ty") mult = 1_000_000_000;

  let normalized: string;
  if (mult > 1) {
    const parts = numStr.split(/[.,]/);
    normalized = parts.length === 2 ? `${parts[0]}.${parts[1]}` : numStr.replace(/[.,]/g, "");
  } else if (/^\d{1,3}([.,]\d{3})+$/.test(numStr)) {
    normalized = numStr.replace(/[.,]/g, "");
  } else {
    normalized = numStr.replace(",", ".");
  }
  const val = Number(normalized) * mult;
  return Number.isFinite(val) ? Math.round(val) : null;
}

export function medianReactions(history: CompetitorPost[]): number | null {
  const nums = (history || [])
    .slice(0, HISTORY_WINDOW)
    .map((p) => p?.reactions)
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r) && r >= 0);
  if (nums.length < MIN_HISTORY_FOR_OUTLIER) return null;
  nums.sort((a, b) => a - b);
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function findOutliers(
  history: CompetitorPost[],
  latest: CompetitorPost[],
  factor = 3,
): CompetitorPost[] {
  const median = medianReactions(history);
  if (median === null || median <= 0) return [];
  const threshold = median * factor;
  return (latest || []).filter(
    (p) => typeof p?.reactions === "number" && Number.isFinite(p.reactions) && p.reactions >= threshold,
  );
}

export function remakePrompt(post: CompetitorPost): string {
  const excerpt = String(post?.text || "").trim().slice(0, 2000);
  return [
    "Hãy viết một bài đăng tiếng Việt mới lấy cảm hứng từ ý tưởng của bài tham khảo dưới đây.",
    "Chỉ lấy ý tưởng, viết hoàn toàn bằng lời mới, không chép câu nào.",
    `Bài tham khảo:\n<<<\n${excerpt}\n>>>`,
    "Chỉ trả về nội dung bài viết mới, không thêm lời dẫn hay giải thích.",
  ].join("\n\n");
}

function storeList(): Competitor[] {
  const db = getDb();
  db.competitors ||= [];
  return db.competitors;
}

export function listCompetitors(): Competitor[] {
  return storeList();
}

export function addCompetitor(input: { url?: string; label?: string; accountId?: string }): Competitor {
  const list = storeList();
  if (list.length >= MAX_COMPETITORS) {
    throw new Error(`Tối đa theo dõi ${MAX_COMPETITORS} Page đối thủ`);
  }
  const url = String(input?.url || "").trim();
  if (!/^https?:\/\/(www\.|m\.|web\.)?facebook\.com\//i.test(url)) {
    throw new Error("Cần nhập link Page Facebook hợp lệ");
  }
  const accountId = String(input?.accountId || "").trim();
  if (!accountId) throw new Error("Cần chọn tài khoản Facebook để đọc Page");
  const acc = (getDb().accounts || []).find((a: any) => a.id === accountId);
  if (!acc) throw new Error("Tài khoản không tồn tại");
  if (list.some((c) => c.url.replace(/\/+$/, "") === url.replace(/\/+$/, ""))) {
    throw new Error("Page này đã có trong danh sách theo dõi");
  }
  const label =
    String(input?.label || "").trim() ||
    url.replace(/^https?:\/\/[^/]+\//i, "").replace(/\/.*$/, "") ||
    url;
  const item: Competitor = {
    id: id("comp"),
    url,
    label,
    accountId,
    posts: [],
    lastScanAt: null,
    nextAt: nowIso(),
  };
  list.push(item);
  saveDb();
  return item;
}

export function deleteCompetitor(competitorId: string): { ok: true } {
  const db = getDb();
  db.competitors ||= [];
  const before = db.competitors.length;
  db.competitors = db.competitors.filter((c: Competitor) => c.id !== competitorId);
  if (db.competitors.length === before) throw new Error("Không tìm thấy Page đối thủ");
  saveDb();
  return { ok: true };
}

export async function scanCompetitor(
  competitorId: string,
): Promise<{ added: number; outliers: CompetitorPost[] }> {
  const list = storeList();
  const comp = list.find((c) => c.id === competitorId);
  if (!comp) throw new Error("Không tìm thấy Page đối thủ");
  const account = (getDb().accounts || []).find((a: any) => a.id === comp.accountId);
  if (!account) throw new Error("Tài khoản dùng để đọc Page đã bị xoá");

  const now = Date.now();
  checkAccount(comp.accountId, now, { kind: "read", hourly: 10, daily: 40 });

  const headless = getDb().settings?.browserHeadless !== false;
  const rawPosts = await readTimelinePosts(account, comp.url, { limit: SCAN_POST_LIMIT, headless });
  recordAction(comp.accountId, comp.url, { kind: "read" });

  const seenAt = nowIso();
  const history = Array.isArray(comp.posts) ? comp.posts : [];
  const existingByUrl = new Map(history.map((p) => [p.url, p]));
  const fetched: CompetitorPost[] = (rawPosts || [])
    .filter((p: any) => p?.url)
    .map((p: any) => ({
      url: String(p.url),
      text: String(p.text || ""),
      reactions: typeof p.reactions === "number" && Number.isFinite(p.reactions) ? p.reactions : null,
      seenAt: existingByUrl.get(String(p.url))?.seenAt || seenAt,
    }));

  const fresh = fetched.filter((p) => !existingByUrl.has(p.url));
  const outliers = findOutliers(history, fresh);

  const mergedMap = new Map<string, CompetitorPost>();
  for (const p of fetched) mergedMap.set(p.url, p);
  for (const p of history) {
    if (!mergedMap.has(p.url)) mergedMap.set(p.url, p);
  }
  comp.posts = [...mergedMap.values()].slice(0, MAX_POSTS_KEPT);
  comp.lastScanAt = seenAt;
  comp.nextAt = new Date(
    Date.now() + SCAN_INTERVAL_MS + Math.floor(Math.random() * SCAN_JITTER_MS),
  ).toISOString();
  saveDb();

  if (outliers.length > 0) {
    log("info", `Đối thủ "${comp.label}": phát hiện ${outliers.length} bài nổi bật bất thường`);
    emit("competitor.viral", {
      competitorId: comp.id,
      label: comp.label,
      url: comp.url,
      outliers,
    }).catch(() => {});
  }

  return { added: fresh.length, outliers };
}

export async function remakeCompetitorPost(post: Partial<CompetitorPost>): Promise<{ content: string }> {
  const text = String(post?.text || "").trim();
  if (!text) throw new Error("Bài viết không có nội dung để viết lại");
  const prompt = remakePrompt({
    url: String(post?.url || ""),
    text,
    reactions: typeof post?.reactions === "number" ? post.reactions : null,
    seenAt: String(post?.seenAt || ""),
  });
  const reply = await askWebChat(prompt, {
    purpose: resolveTextPurpose("write"),
    timeoutMs: 180_000,
  });
  return { content: reply.text.trim() };
}

async function competitorsTick(now = Date.now()): Promise<number> {
  let scanned = 0;
  for (const comp of storeList()) {
    const dueMs = comp.nextAt ? Date.parse(comp.nextAt) : 0;
    if (Number.isFinite(dueMs) && dueMs > now) continue;
    try {
      await scanCompetitor(comp.id);
      scanned++;
    } catch (err: any) {
      if (err?.limit) break;
      log("warn", `Quét đối thủ "${comp.label}" lỗi: ${err?.message || err}`);
    }
  }
  return scanned;
}

export function startCompetitors(): void {
  tasks.registerTicker("competitors", TICK_MS, () => competitorsTick());
}
