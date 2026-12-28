import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, noFormula } from "../../../infrastructure/util.js";
import { readGroupFeed, readPostComments } from "./browser.js";
import { getAccount } from "../accounts/accounts.js";

// Săn khách — bản rút gọn của "Lead Radar" (fbaimkt): quét feed nhóm theo thứ tự
// thời gian, lọc bài theo từ khoá, trích SĐT Việt Nam, lưu lead + xuất CSV.

export const VN_PHONE = /(?:\+?84|0)[\s.-]?[35789](?:[\s.-]?\d){8}\b/g;

/** Che SĐT trước khi đưa chữ của khách cho AI. */
export const maskPhones = (text: unknown) => String(text || "").replace(VN_PHONE, "[SĐT]");

/** Chuẩn hoá SĐT VN về dạng 0xxxxxxxxx, loại số trùng kiểu 09xx... và 849xx. */
export function normPhones(text: unknown): string[] {
  const out = new Set<string>();
  for (const raw of String(text || "").match(VN_PHONE) || []) {
    let d = raw.replace(/\D/g, "");
    if (d.startsWith("84")) d = "0" + d.slice(2);
    if (/^0[35789]\d{8}$/.test(d)) out.add(d);
  }
  return [...out];
}

/**
 * Chuẩn hoá link hồ sơ khách. Chỉ nhận link facebook/instagram/tiktok hợp lệ;
 * loại link bài viết, ảnh, video, và các link rác mà GraphQL hay trả kèm.
 */
export function normProfileUrl(u: unknown) {
  if (typeof u !== "string") return null;
  const s = u.trim();
  if (!/^https?:\/\//i.test(s)) return null;
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const okHost =
    host === "facebook.com" ||
    host === "fb.com" ||
    host.endsWith(".facebook.com") ||
    host === "instagram.com" ||
    host.endsWith(".instagram.com") ||
    host === "tiktok.com" ||
    host.endsWith(".tiktok.com");
  if (!okHost) return null;

  const seg = parsed.pathname.replace(/^\/+|\/+$/g, "");
  // Tên tác giả trong bài nhóm trỏ tới /groups/<nhóm>/user/<id> — đổi về link hồ sơ để nhắn được.
  const member = seg.match(/^groups\/[^/]+\/user\/(\d+)$/i);
  if (member) return `https://${parsed.hostname}/profile.php?id=${member[1]}`;
  // Trang chủ trần (facebook.com/, m.facebook.com/) không phải hồ sơ của ai cả.
  if (!seg) return null;
  if (/^(posts|permalink|photo|watch|reel|video|groups|messages|hashtag|explore|share)(\/|$)/i.test(seg)) return null;
  if (/sha256/i.test(parsed.pathname)) return null;
  // profile.php cần id đi kèm mới là hồ sơ.
  if (/^profile\.php$/i.test(seg) && !parsed.searchParams.get("id")) return null;
  // Bỏ tham số theo dõi (__cft__, comment_id…); profile.php chỉ cần id.
  const profileId = /^profile\.php$/i.test(seg) ? `?id=${encodeURIComponent(parsed.searchParams.get("id") || "")}` : "";
  return `https://${parsed.hostname}${parsed.pathname}${profileId}`;
}

const authorName = (v: unknown) => String(v || "").replace(/\s*[·\n].*$/s, "").replace(/\s+Theo dõi.*$/s, "").trim();

/** Cùng một khách? Một bài có nhiều người: lead của người bình luận tách theo người, lead của bài thì không. */
function sameLead(old: Record<string, any>, raw: {postUrl: string; author: string; authorUrl?: string | null; inComments?: boolean}) {
  if (old.postUrl !== raw.postUrl) return false;
  const sameName = authorName(old.author).toLowerCase() === raw.author.toLowerCase();
  const oldFromComment = !!(old.inComments || old.commentUrl);
  if (!raw.inComments) return !oldFromComment || sameName;
  if (!oldFromComment) return false;
  return old.authorUrl && raw.authorUrl ? old.authorUrl === raw.authorUrl : sameName;
}

export function matches(post: Record<string, any>, keywords: string[]) {  if (!keywords?.length) return true;
  const hay = `${post.text || ""} ${post.author || ""}`.toLowerCase();
  return keywords.some((k) => hay.includes(k.toLowerCase().trim()));
}

/**
 * Quét một nhóm: đọc feed → lọc từ khoá → (tuỳ chọn) đọc bình luận tìm SĐT → lưu lead.
 * input: { accountId, groupId, keywords?: string[], readComments?: boolean, limit?: number }
 */
export async function scanGroup(input: Record<string, any>) {
  const db = getDb();
  const account = getAccount(input.accountId);
  if (!account) throw new Error("không tìm thấy account");
  if (account.platform !== "facebook") throw new Error("Săn khách hiện chỉ hỗ trợ Facebook");

  const scanId = id("scan");
  const scan = {
    id: scanId,
    at: nowIso(),
    accountId: account.id,
    groupId: input.groupId,
    keywords: input.keywords || [],
    status: "running",
    scanned: 0,
    found: 0,
    newLeads: 0,
  };
  db.leads ??= [];
  db.leadScans ??= [];
  db.leadScans.unshift(scan);
  db.leadScans = db.leadScans.slice(0, 100);
  saveDb();

  try {
    const posts = await readGroupFeed(account, input.groupId, { limit: input.limit || 20, headless: true });
    scan.scanned = posts.length;
    let found = 0;
    let fresh = 0;

    for (const p of posts) {
      if (!matches(p, input.keywords)) continue;
      found++;
      let phones = normPhones(`${p.text} ${p.imgAlt || ""}`);
      let commentTexts: string[] = [];
      if (input.readComments && phones.length === 0) {
        try {
          const cs = await readPostComments(account, p.url, { limit: 30 });
          commentTexts = cs.map((c) => c.text || "");
          phones = normPhones([p.text, ...commentTexts].join(" "));
        } catch { /* bài bị khoá bình luận thì bỏ qua */ }
      }
      const lead = {
        id: id("lead"),
        at: nowIso(),
        scanId,
        accountId: account.id,
        groupId: input.groupId,
        author: authorName(p.author),
        authorUrl: normProfileUrl(p.authorUrl),
        text: (p.text || "").slice(0, 800),
        postUrl: p.url,
        phones,
        inComments: phones.length > 0 && commentTexts.length > 0,
        status: "new", // new | contacted | saved | ignored
      };
      // Lead của bài: không gộp vào người bình luận dưới bài đó.
      const old = db.leads.find((l: Record<string, any>) => sameLead(l, { ...lead, inComments: false }));
      if (!old) {
        db.leads.unshift(lead);
        fresh++;
      } else {
        // cập nhật SĐT cho lead cũ nếu lần này bắt được thêm
        old.phones ??= [];
        for (const ph of phones) if (!old.phones.includes(ph)) old.phones.push(ph);
        old.authorUrl ||= lead.authorUrl;
      }
    }
    db.leads = capLeads(db.leads);
    scan.status = "done";
    scan.found = found;
    scan.newLeads = fresh;
    saveDb();
    log("info", `Săn khách nhóm ${input.groupId}: quét ${scan.scanned} bài, khớp ${found}, lead mới ${fresh}`);
    return scan;
  } catch (caught) {
    const err = asError(caught);
    scan.status = "error";
    Object.assign(scan, {error: err.message});
    saveDb();
    log("error", `Săn khách lỗi: ${err.message}`);
    throw err;
  }
}

const LEAD_CAP = 2000;
/** Vượt trần thì bỏ khách mới hoặc đã bỏ qua cũ nhất trước; khách đã lưu, đã liên hệ được giữ. */
export function capLeads<T extends { status?: string }>(leads: T[], max = LEAD_CAP): T[] {
  let drop = leads.length - max;
  if (drop <= 0) return leads;
  const gone = new Set<T>();
  for (let i = leads.length - 1; i >= 0 && drop > 0; i--) {
    if (["new", "ignored", "skipped", undefined].includes(leads[i].status)) { gone.add(leads[i]); drop--; }
  }
  return leads.filter((l) => !gone.has(l)).slice(0, max);
}

export function listLeads({ status, q, limit = 300 }: {status?: string | null; q?: string | null; limit?: number} = {}) {
  const db = getDb();
  let out = (db.leads || []).map((l: { phones: string[]; phone: string; author: string; status: string }) => {
    // lead từ radar cũ (fbaimkt-style) có schema khác — chuẩn hoá về schema mới
    if (!Array.isArray(l.phones)) l.phones = l.phone ? [l.phone] : [];
    l.author = String(l.author || "").replace(/\s*[·\n].*$/s, "").replace(/\s+Theo dõi.*$/s, "").trim();
    l.status ??= "new";
    return l;
  });
  if (status) out = out.filter((l: { status: string }) => l.status === status);
  if (q) {
    const s = q.toLowerCase();
    out = out.filter((l: { author: string; text: string; phones: string[] }) => `${l.author} ${l.text} ${l.phones.join(" ")}`.toLowerCase().includes(s));
  }
  return out.slice(0, limit);
}

export function updateLead(leadId: string, patch: Record<string, any>) {
  const db = getDb();
  const lead = (db.leads || []).find((l: { id: string }) => l.id === leadId);
  if (!lead) throw new Error("không tìm thấy lead");
  if (!["new", "contacted", "saved", "ignored"].includes(patch.status)) delete patch.status;
  Object.assign(lead, patch);
  saveDb();
  return lead;
}

export function deleteLead(leadId: string) {
  const db = getDb();
  db.leads = (db.leads || []).filter((l: { id: string }) => l.id !== leadId);
  saveDb();
  return { deleted: true };
}

export function listScans() {
  return (getDb().leadScans || []).slice(0, 50);
}

/**
 * Nhận lead từ lượt quét trong trình duyệt của app (browser-tasks.ts). Dedupe theo bài (và theo người nếu là bình luận), gộp SĐT mới vào lead cũ.
 */
export function ingestLeads(input: {leads?: Record<string, any>[]; stats?: Record<string, number>; groupId?: string; source?: string} = {}) {
  const db = getDb();
  db.leads ??= [];
  db.leadScans ??= [];

  const scanId = id("scan");
  const incoming = Array.isArray(input.leads) ? input.leads : [];
  let created = 0;
  let enriched = 0;
  let skipped = 0;

  for (const raw of incoming) {
    const url = raw.postUrl || "";
    const phones = normPhones((raw.phones || []).join(" "));
    const text = String(raw.text || "").slice(0, 800);
    if (!url && !text) { skipped++; continue; }
    const authorUrl = normProfileUrl(raw.authorUrl);
    const author = authorName(raw.author);
    // Không có link bài thì chỉ so trong lượt này, theo đoạn đầu nội dung.
    const existing = db.leads.find((l: Record<string, any>) => url
      ? sameLead(l, { postUrl: url, author, authorUrl, inComments: !!raw.inComments })
      : l.scanId === scanId && !l.postUrl && String(l.text).slice(0, 80) === text.slice(0, 80));
    if (existing) {
      let touched = false;
      existing.phones ??= [];
      for (const p of phones) if (!existing.phones.includes(p)) { existing.phones.push(p); touched = true; }
      // lead cũ có thể chưa có link hồ sơ — bổ sung khi lần quét này bắt được
      if (!existing.authorUrl && authorUrl) { existing.authorUrl = authorUrl; touched = true; }
      if (touched) enriched++; else skipped++;
      continue;
    }
    const lead = {
      id: id("lead"),
      at: nowIso(),
      scanId,
      accountId: raw.accountId || null,
      groupId: raw.groupId || input.groupId || null,
      author,
      authorUrl,
      text,
      postUrl: url,
      phones,
      inComments: !!raw.inComments,
      intent: raw.intent || "unknown",
      source: input.source || raw.source || "browser",
      status: "new",
    };
    db.leads.unshift(lead);
    created++;
  }

  db.leads = capLeads(db.leads);
  const scan = {
    id: scanId,
    at: nowIso(),
    source: input.source || "browser",
    groupId: input.groupId || null,
    status: "done",
    scanned: input.stats?.scanned ?? incoming.length,
    found: incoming.length,
    newLeads: created,
    enriched,
    skipped,
  };
  db.leadScans.unshift(scan);
  db.leadScans = db.leadScans.slice(0, 100);
  saveDb();
  if (created) log("info", `Thêm ${created} lead mới (${input.source || "browser"})`);
  return { ok: true, scanId, received: incoming.length, created, enriched, skipped, scan };
}

/** Xuất CSV để mở thẳng trong Excel (có BOM UTF-8). */
export function leadsCsv() {
  const rows = [["Ngày", "Nhóm", "Tác giả", "SĐT", "Trong bình luận", "Trạng thái", "Nội dung", "Link"]];
  for (const l of listLeads({ limit: Infinity })) {   // tệp xuất phải đủ, màn hình mới cắt bớt
    rows.push([
      l.at, l.groupId, l.author, (l.phones||[]).join("; "),
      l.inComments ? "có" : "", l.status, (l.text || "").replace(/\s+/g, " ").slice(0, 200), l.postUrl,
    ]);
  }
  const esc = (v: unknown) => `"${noFormula(String(v ?? "")).replace(/"/g, '""')}"`;
  return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}
