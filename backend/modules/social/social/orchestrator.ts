type BoardRow = { id: string; kind: string; who: string; at: string; status: string; [key: string]: unknown };
import { getDb } from "../../../infrastructure/store.js";
import { listInbox } from "./inbox.js";

/**
 * Bảng điều phối hợp nhất.
 *
 * Vì sao cần: việc trong app này đến từ BA nguồn khác nhau —
 *   1. người bấm trên dashboard,
 *   2. trợ lý AI tự quyết định gọi tool,
 *   3. lịch hẹn giờ (bài hẹn giờ, job interval, vòng lặp chăm khách).
 * Mỗi nguồn nằm trong một mảng riêng của db và có một màn hình riêng, nên người
 * vận hành KHÔNG có chỗ nào nhìn thấy "lúc này hệ thống đang định làm gì".
 * Module này gom tất cả về một danh sách phẳng, mỗi dòng có nhãn `who` để biết
 * việc đó do ai khởi xướng, cộng thêm một dòng thời gian ngắn.
 *
 * Chỉ ĐỌC. Không tự chạy gì, không sửa db — nhờ vậy gọi từ route nào cũng an toàn.
 */

/** Ai khởi xướng. Giữ đúng ba giá trị để UI tô ba màu. */
export const WHO = {
  human: { key: "human", label: "Người điều phối", short: "Người" },
  ai: { key: "ai", label: "Trợ lý AI", short: "AI" },
  schedule: { key: "schedule", label: "Lịch tự động", short: "Lịch" },
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Nháp",
  review: "Chờ duyệt",
  scheduled: "Đã hẹn giờ",
  publishing: "Đang đăng",
  published: "Đã đăng",
  partial: "Đăng một phần",
  failed: "Lỗi",
  running: "Đang chạy",
  queued: "Trong hàng chờ",
  approved: "Đã duyệt, chờ gửi",
  sending: "Đang gửi",
  sent: "Đã gửi",
  skipped: "Tạm hoãn",
  skip: "Bỏ qua",
  active: "Đang bật",
  paused: "Tạm dừng",
  stopped: "Đã dừng",
  idle: "Chờ",
  done: "Xong",
  new: "Mới",
  open: "Chưa xử lý",
  replied: "Đã trả lời",
};

/** Trạng thái còn "đang treo" — tức là còn việc phải làm, đáng đưa lên bảng. */
const LIVE: Record<string, Set<string>> = {
  post: new Set(["draft", "review", "scheduled", "publishing"]),
  comment: new Set(["draft", "review", "scheduled", "publishing"]),
  engagement: new Set(["queued", "running", "paused"]),
  outreach: new Set(["draft", "approved", "sending"]),
  agentRun: new Set(["running"]),
  job: new Set(["idle", "running"]),
  inbox: new Set(["open", "new"]),
};

const short = (s: unknown, n = 90) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const accIndex = () => {
  const d = getDb();
  const byId = new Map((d.accounts || []).map((a) => [a.id, a]));
  return (accountId: string) => {
    const a = byId.get(accountId);
    return a ? { label: a.label || a.id, platform: a.platform || "" } : { label: "", platform: "" };
  };
};

const stamp = (v: string) => {
  const t = Date.parse(v || "");
  return Number.isNaN(t) ? 0 : t;
};

/* --------------------------- từng nguồn việc ---------------------------- */

function fromPosts(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const p of getDb().posts || []) {
    const live = LIVE[p.kind] || LIVE.post;
    // Bài đã đăng xong thì chỉ giữ lại nếu còn nơi chưa đăng (partial).
    const unfinished = p.status === "partial";
    if (!live.has(p.status) && !unfinished) continue;
    const who = p.source === "agent" ? "ai" : p.scheduledAt ? "schedule" : "human";
    const names = (p.targets || []).map((t: { targetName: string; type: string }) => t.targetName || t.type).filter(Boolean);
    rows.push({
      id: p.id,
      kind: p.kind === "comment" ? "comment" : "post",
      kindLabel: p.kind === "comment" ? "Bình luận" : "Bài viết",
      who,
      title: short(p.content || (p.media || []).length ? p.content : "(bài chỉ có ảnh)", 80) || "(bài chỉ có ảnh)",
      detail: names.length ? `→ ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}` : "",
      status: p.status,
      statusLabel: STATUS_LABEL[p.status] || p.status,
      at: p.scheduledAt || p.createdAt || "",
      editable: true,
      href: "#planner",
      note: p.note || p.lastError || "",
      account: acc((p.targets || [])[0]?.accountId),
    });
  }
  return rows;
}

function fromCampaigns(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const c of getDb().campaigns || []) {
    if (!c.active) continue;
    rows.push({
      id: c.id,
      kind: "campaign",
      kindLabel: "Chiến dịch",
      who: c.source === "agent" ? "ai" : "human",
      title: short(c.name || "Chiến dịch", 80),
      detail: `${(c.groups || []).length} nhóm · tối đa ${c.dailyLimit ?? "?"} lượt/ngày`,
      status: "active",
      statusLabel: STATUS_LABEL.active,
      at: c.createdAt || "",
      editable: false,
      href: "#campaigns",
      note: "",
      account: acc(c.accountId),
    });
  }
  return rows;
}

function fromEngagements(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const j of getDb().engagements || []) {
    if (!LIVE.engagement.has(j.status)) continue;
    rows.push({
      id: j.id,
      kind: "engagement",
      kindLabel: "Tương tác hàng loạt",
      who: j.source === "agent" ? "ai" : "human",
      title: `${(j.items || []).length} bài cần tương tác`,
      detail: j.comments?.[0] ? short(j.comments[0], 60) : j.reaction ? `thả cảm xúc ${j.reaction}` : "",
      status: j.status,
      statusLabel: STATUS_LABEL[j.status] || j.status,
      at: j.createdAt || "",
      editable: false,
      href: "#engage",
      note: "",
      account: acc((j.accountIds || [])[0]),
    });
  }
  return rows;
}

function fromOutreach(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const it of getDb().outreach?.items || []) {
    if (!LIVE.outreach.has(it.status)) continue;
    rows.push({
      id: it.id,
      kind: "outreach",
      kindLabel: "Chăm khách",
      who: it.source === "agent" ? "ai" : "human",
      title: short(it.text || it.leadName || "Tin nhắn chăm khách", 80),
      detail: it.leadName ? `→ ${it.leadName}` : it.phone ? `→ ${it.phone}` : "",
      status: it.status,
      statusLabel: STATUS_LABEL[it.status] || it.status,
      at: it.createdAt || it.at || "",
      editable: true,
      href: "#outreach",
      note: it.error || "",
      account: acc(it.accountId),
    });
  }
  return rows;
}

function fromAgentRuns(_acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const r of (getDb().agentRuns || []).slice(0, 20)) {
    if (!LIVE.agentRun.has(r.status)) continue;
    const step = (r.steps || []).at?.(-1);
    rows.push({
      id: r.id,
      kind: "agentRun",
      kindLabel: "Lượt chạy AI",
      who: "ai",
      title: short(r.goal || "Mục tiêu", 80),
      detail: step ? `bước ${(r.steps || []).length}/${16} · ${step.tool || ""}` : "đang nghĩ",
      status: r.status,
      statusLabel: STATUS_LABEL[r.status] || r.status,
      at: r.createdAt || r.startedAt || r.at || "",
      editable: true,
      href: "#agent",
      note: "",
      account: { label: "", platform: "" },
    });
  }
  return rows;
}

function fromJobs(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  for (const j of getDb().jobs || []) {
    if (!LIVE.job.has(j.status)) continue;
    const every = j.schedule?.type === "interval" && j.schedule.everySec ? `mỗi ${Math.round(j.schedule.everySec / 60)} phút` : "";
    rows.push({
      id: j.id,
      kind: "job",
      kindLabel: "Job tự động",
      who: j.schedule && j.schedule.type !== "manual" ? "schedule" : "human",
      title: short(j.name || j.opId || "Job", 80),
      detail: [j.platform, j.opId, every].filter(Boolean).join(" · "),
      status: j.status,
      statusLabel: STATUS_LABEL[j.status] || j.status,
      at: j.nextRunAt || j.lastRunAt || j.createdAt || "",
      editable: false,
      href: "#jobs",
      note: "",
      account: acc((j.accountIds || [])[0]),
    });
  }
  return rows;
}

function fromInbox(acc: ReturnType<typeof accIndex>) {
  const rows: BoardRow[] = [];
  let items: Record<string, string>[] = [];
  try {
    // listInbox trả { items, accounts, unread } — không phải mảng.
    const box = listInbox({});
    items = Array.isArray(box) ? box : box.items || [];
  } catch {
    return rows;
  }
  for (const it of items) {
    const st = it.status || "open";
    if (!LIVE.inbox.has(st)) continue;
    rows.push({
      id: it.id,
      kind: "inbox",
      kindLabel: it.platform === "zalo" ? "Tin Zalo" : "Bình luận Facebook",
      who: "human",
      title: short(`${it.author || "Khách"}: ${it.text || ""}`, 80),
      detail: it.platform === "zalo" ? "nhắn Zalo" : "bình luận công khai",
      status: st,
      statusLabel: STATUS_LABEL[st] || st,
      at: it.at || it.receivedAt || it.createdAt || "",
      editable: true,
      href: "#inbox",
      note: "",
      account: acc(it.accountId),
    });
  }
  return rows;
}

/* ------------------------------ ghép lại -------------------------------- */

const KIND_ORDER = ["post", "comment", "campaign", "engagement", "outreach", "agentRun", "job", "inbox"];

/**
 * Toàn bộ việc đang treo, gộp mọi nguồn.
 * @param {{who?: "human"|"ai"|"schedule", kind?: string, limit?: number}} opts
 */
export function board({ who = "", kind = "", limit = 200 } = {}) {
  const acc = accIndex();
  let rows = [
    ...fromAgentRuns(acc),
    ...fromPosts(acc),
    ...fromCampaigns(acc),
    ...fromEngagements(acc),
    ...fromOutreach(acc),
    ...fromJobs(acc),
    ...fromInbox(acc),
  ].filter((r) => (!who || r.who === who) && (!kind || r.kind === kind));

  // Việc đang chạy lên trước, rồi tới mốc thời gian.
  const live = new Set(["publishing", "running", "sending", "queued", "active", "approved"]);
  rows.sort((a, b) => {
    const la = live.has(a.status) ? 0 : 1;
    const lb = live.has(b.status) ? 0 : 1;
    if (la !== lb) return la - lb;
    const ka = KIND_ORDER.indexOf(a.kind);
    const kb = KIND_ORDER.indexOf(b.kind);
    if (ka !== kb) return ka - kb;
    return stamp(b.at) - stamp(a.at);
  });

  const counts: Record<string, number> = { human: 0, ai: 0, schedule: 0, total: rows.length, live: 0 };
  const byKind: Record<string, number> = {};
  for (const r of rows) {
    counts[r.who] = (counts[r.who] || 0) + 1;
    if (live.has(r.status)) counts.live += 1;
    byKind[r.kind] = (byKind[r.kind] || 0) + 1;
  }
  return { rows: rows.slice(0, limit), counts, byKind, at: new Date().toISOString() };
}

/** Việc sắp tới gần nhất — để hiện một dòng "tiếp theo" trên đầu trang. */
export function nextUp() {
  const now = Date.now();
  const cands: {id: string; what: string; at: string; inMs: number; kind?: string}[] = [];
  for (const p of getDb().posts || []) {
    if (p.status !== "scheduled" || !p.scheduledAt) continue;
    const t = stamp(p.scheduledAt);
    if (t >= now) cands.push({ id: p.id, what: `Đăng bài: ${short(p.content, 60) || "(ảnh)"}`, at: p.scheduledAt, inMs: t - now });
  }
  for (const j of getDb().jobs || []) {
    if (!j.nextRunAt) continue;
    const t = stamp(j.nextRunAt);
    if (t >= now) cands.push({ id: j.id, what: `Job: ${short(j.name || j.opId, 60)}`, at: j.nextRunAt, inMs: t - now });
  }
  for (const c of getDb().campaigns || []) {
    if (!c.active || !c.lastRunAt) continue;
    const t = stamp(c.lastRunAt) + Number(c.intervalMin || 0) * 60_000;
    if (t >= now) cands.push({ id: c.id, what: `Chiến dịch: ${short(c.name, 60)}`, at: new Date(t).toISOString(), inMs: t - now });
  }
  cands.sort((a, b) => a.inMs - b.inMs);
  return cands[0] || null;
}

/** Số đếm gọn cho huy hiệu trên menu. Không ném lỗi bao giờ. */
export function badges() {
  try {
    const b = board({ limit: 0 });
    return { total: b.counts.total, live: b.counts.live, human: b.counts.human, ai: b.counts.ai, schedule: b.counts.schedule };
  } catch {
    return { total: 0, live: 0, human: 0, ai: 0, schedule: 0 };
  }
}
