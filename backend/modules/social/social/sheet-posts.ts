// Dòng Google Sheet ↔ bài trong Lịch đăng. Sheet là nguồn nội dung; app chỉ ghi kết quả về.
import { getDb, saveDb, flushDb } from "../../../infrastructure/store.js";
import { createPost, updatePost, type Post } from "./posts.js";
import { pageFieldId, runInField } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";
import { checkSheetFile, sheetMediaName, sheetMediaProgress } from "./sheet-media.js";

interface RowReply { id: string; result: string; keep?: true; full?: true; need?: { fileId: string; offset: number }[] }
interface Target { accountId: string; type: string; targetId: string; targetName: string }
type Link = { postId: string; applied: string; exact?: true };

const MAX_ROWS = 500, MAX_TARGETS = 50, MAX_FILES = 10, MAX_CONTENT = 60_000;
const DAY = 86_400_000, VN_OFFSET = 7 * 3_600_000;

export function parseSheetTime(text: string): string | null {
  const s = String(text ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return Number.isNaN(Date.parse(s)) ? null : new Date(s).toISOString();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const [, day, month, year, hour, minute] = m.map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return new Date(d.getTime() - VN_OFFSET).toISOString();
}

const vnShort = (iso: string) => {
  const t = new Date(Date.parse(iso) + VN_OFFSET).toISOString();
  return `${t.slice(8, 10)}/${t.slice(5, 7)} ${t.slice(11, 16)}`;
};

/** Chỉ đọc cache đã có, không gọi mạng. */
export function sheetTargets(): { label: string; target: Target }[] {
  const list: { base: string; account: string; key: string; target: Target }[] = [];
  for (const a of getDb().accounts as any[]) {
    if (a.platform !== "facebook") continue;
    const add = (kind: string, name: string, type: string, targetId: string) =>
      list.push({ base: `${kind} · ${name}`, account: String(a.label), key: targetId || String(a.id), target: { accountId: a.id, type, targetId, targetName: name } });
    add("Trang cá nhân", String(a.pagesCache?.profile?.name || a.label), "profile", "");
    for (const p of a.pagesCache?.pages ?? []) add("Trang", String(p.name), "page", String(p.id));
    for (const g of a.groupsCache?.groups ?? []) add("Nhóm", String(g.name), "group", String(g.id));
  }
  const count = (labels: string[]) => labels.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>());
  const bases = count(list.map((t) => t.base));
  const named = list.map((t) => ({ ...t, label: bases.get(t.base)! > 1 ? `${t.base} (${t.account})` : t.base }));
  const names = count(named.map((t) => t.label));
  const keyed = named.map((t) => ({ ...t, label: names.get(t.label)! > 1 ? `${t.label} #${t.key}` : t.label }));
  // Hai nick trùng tên ở cùng một nơi: thêm mã tài khoản.
  const full = count(keyed.map((t) => t.label));
  return keyed.map((t) => ({ label: full.get(t.label)! > 1 ? `${t.label} @${t.target.accountId}` : t.label, target: t.target }));
}

function describe(post: Post, status: string): string {
  const results = Object.values(post.results ?? {}) as { status?: string; url?: string; error?: string; unsure?: boolean }[];
  const done = results.filter((r) => r.status === "ok" || r.status === "pending");
  const error = results.find((r) => r.error)?.error || "không rõ lỗi";
  switch (post.status) {
    case "scheduled": return post.note || `Đã hẹn ${vnShort(post.scheduledAt!)}`;
    case "publishing": return "Đang đăng";
    case "published": {
      const url = done.find((r) => r.url)?.url;
      return `Đã đăng${url ? ` ${url}` : ""}${done.some((r) => r.status === "pending") ? " (chờ nhóm duyệt)" : ""}`;
    }
    case "partial": return `Đăng một phần ${done.length}/${post.targets?.length ?? results.length}: ${error}`;
    // Chưa rõ đã lên chưa: câu lỗi đã dặn kiểm tra trên Facebook, thêm dòng mới là dễ đăng hai lần.
    case "failed": return results.some((r) => r.unsure) ? `Lỗi: ${error}` : `Lỗi: ${error}. Muốn đăng lại thì thêm dòng mới.`;
    default:
      if (status === "cancelled") return "Đã huỷ";
      if (status !== "approved") return "Chưa duyệt";
      return done.length ? "Đã dừng sau khi đăng một phần. Muốn đăng bản mới thì thêm dòng mới." : "Đang giữ trong app";
  }
}

const started = (post: Post) =>
  ["publishing", "published", "partial", "failed"].includes(post.status)
  || Object.values(post.results ?? {}).some((r: any) => r.status === "ok" || r.status === "pending" || r.unsure);

// Ghi thẳng, không qua updatePost: kênh đã bị gỡ khỏi app vẫn phải dừng được.
function hold(post: Post) {
  delete post.note;
  delete post.retryAfter;
  Object.assign(post, { status: "draft", updatedAt: new Date().toISOString() });
  saveDb();
}

const textList = (value: unknown) => (Array.isArray(value) ? value : []);

function syncRow(row: Record<string, unknown>, targets: ReturnType<typeof sheetTargets>, now: number): Omit<RowReply, "id"> {
  const id = String(row.id), status = String(row.status), rev = String(row.rev ?? "");
  if (!["draft", "approved", "cancelled"].includes(status) || !rev || rev.length > 100) throw new Error("Dòng thiếu trạng thái hoặc mã phiên bản");
  const db = getDb() as any;
  db.postSheet ||= {};
  const link: Link | undefined = db.postSheet[id];
  const post: Post | undefined = link && (db.posts ?? []).find((p: Post) => p.id === link.postId);
  const applied = `${status}:${rev}`;
  if (link) {
    if (!post && status !== "approved") return { result: "Đã huỷ" };
    if (!post) throw new Error("Bài đã bị xoá trong app. Muốn đăng lại thì thêm dòng mới.");
    // Lịch hẹn trước khi nhãn có "@mã tài khoản": nick trùng tên có thể đã bị chọn nhầm, dừng để chủ chọn lại.
    const twin = (p: Target) => targets.some((t) => t.label.endsWith(` @${p.accountId}`) && t.target.type === p.type && t.target.targetId === p.targetId);
    if (!link.exact && post.status === "scheduled" && (post.targets as Target[]).some(twin)) { hold(post); link.applied = ""; }
    // Nơi đang đăng thì chưa dừng được: Sheet giữ ID để hỏi lại. Rút bài ngay để publisher dừng ở nơi kế tiếp và không tự hẹn lại.
    if (post.status === "publishing" && status !== "approved") {
      const result = describe(post, status);
      hold(post);
      link.applied = "";
      saveDb();
      return { result, keep: true };
    }
    if (link.applied === applied) return { result: describe(post, status) };
    // Sheet đã khác bản đang hẹn: dừng bản cũ ngay, kể cả khi bản mới còn phải tải tệp hay bị lỗi.
    const stopped = post.status === "scheduled";
    if (stopped) { hold(post); link.applied = ""; } // quay lại đúng bản cũ vẫn phải hẹn lại được
    // `stash` = bài đã đăng rồi được sửa trong app: Sheet không được tự hẹn lại.
    if ((started(post) || (!stopped && post.stash)) && !(stopped && status !== "approved")) return { result: describe(post, status) };
  }

  if (status !== "approved") {
    if (!link) return { result: status === "cancelled" ? "Đã huỷ" : "" };
    hold(post!);
    link.applied = applied;
    saveDb();
    return { result: status === "cancelled" ? "Đã huỷ" : "Chưa duyệt" };
  }
  if (row.files === undefined) return { result: "", full: true };

  const content = String(row.content ?? "").trim();
  if (content.length > MAX_CONTENT) throw new Error(`Nội dung dài quá ${MAX_CONTENT} ký tự`);
  const scheduledAt = parseSheetTime(String(row.at ?? ""));
  if (!scheduledAt) throw new Error("Giờ đăng không đúng dạng dd/mm/yyyy hh:mm");
  if (Date.parse(scheduledAt) < now - DAY) throw new Error("Giờ đăng đã qua hơn 1 ngày, sửa lại giờ");

  const labels = textList(row.targets).map((l) => String(l).trim()).filter(Boolean);
  if (!labels.length || labels.length > MAX_TARGETS) throw new Error(`Chọn từ 1 đến ${MAX_TARGETS} nơi đăng`);
  const picked = labels.map((label) => {
    const [found, other] = targets.filter((t) => t.label === label);
    if (other) throw new Error(`Có nhiều nơi đăng cùng tên "${label}". Đổi tên tài khoản rồi chọn lại.`);
    if (!found) throw new Error(`Không thấy nơi đăng "${label}". Chép đúng tên ở tab Nơi đăng.`);
    return found.target;
  });

  if (textList(row.files).length > MAX_FILES) throw new Error(`Mỗi dòng tối đa ${MAX_FILES} tệp`);
  const files = textList(row.files).map(checkSheetFile);
  const progress = files.map((f) => ({ file: f, ...sheetMediaProgress(f) }));
  const missing = progress.filter((p) => !p.done);
  if (missing.length) {
    const percent = Math.floor((100 * progress.reduce((n, p) => n + p.offset, 0)) / files.reduce((n, f) => n + f.size, 0));
    return { result: `Đang tải ${percent}%`, need: missing.map((p) => ({ fileId: p.file.id, offset: p.offset })) };
  }

  const input = {
    content,
    media: files.map((f) => ({ name: f.name || "tệp", type: f.type, dataUrl: "", url: `/media/${sheetMediaName(f)}` })),
    targets: picked,
    format: !files.length ? "status" : files.some((f) => f.type.startsWith("video")) ? "video" : "photo",
    scheduledAt,
    status: "scheduled",
    source: "sheet",
  };
  // Sheet không chọn lĩnh vực: bài theo Page đầu tiên trong dòng. Page khác lĩnh vực hoặc chưa gán thì báo lỗi ở dòng.
  const page = picked.find((t) => t.type === "page");
  const fieldId = (page && pageFieldId(page.targetId)) || DEFAULT_FIELD_ID;
  // Tạo bài và ghi bảng nối liền nhau, không await ở giữa, để một dòng không sinh hai bài.
  const saved = link ? updatePost(link.postId, input, fieldId) : runInField(fieldId, () => createPost(input));
  db.postSheet[id] = { postId: saved.id, applied, exact: true };
  saveDb();
  return { result: describe(saved as Post, status) };
}

export async function syncSheetRows(rows: unknown, now = Date.now()): Promise<{ targets: string[]; rows: RowReply[] }> {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new Error(`cần danh sách dòng, tối đa ${MAX_ROWS}`);
  const targets = sheetTargets();
  const seen = new Set<string>();
  const replies = rows.map((raw): RowReply => {
    const row = (raw || {}) as Record<string, unknown>;
    const id = String(row.id ?? "");
    try {
      if (!/^[\w-]{1,80}$/.test(id)) throw new Error("Dòng thiếu ID");
      if (seen.has(id)) throw new Error("Trùng ID với dòng khác");
      seen.add(id);
      return { id, ...syncRow(row, targets, now) };
    } catch (error) {
      return { id, result: `Lỗi: ${(error as Error).message}`, keep: true };
    }
  });
  await flushDb(); // chỉ trả lời khi đã lưu
  return { targets: targets.map((t) => t.label), rows: replies };
}
