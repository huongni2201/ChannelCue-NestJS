import { getDb, saveDb } from "../../../infrastructure/store.js";
import { fieldStamp, inCurrentField } from "../../../infrastructure/fields.js";
import { id } from "../../../infrastructure/util.js";
import { contentOf, readContent, type Channel, type ContentType } from "../../../../shared/post-content.js";

export const CATEGORY_KEYS = ["huu-ich", "cau-chuyen", "tuong-tac", "ban-hang"] as const;
const STATUSES = ["new", "picked", "dropped", "used"] as const;
const SOURCE_KINDS = ["competitor", "question", "trend"];
const DUPLICATE_WINDOW_MS = 60 * 86_400_000;
const MAX_IDEAS = 300;

export type IdeaCategory = (typeof CATEGORY_KEYS)[number];
export type IdeaSource = { kind: "competitor" | "question" | "trend"; ref: string; text: string };
export interface Idea {
  id: string; title: string; angle: string; why: string; category: IdeaCategory;
  sources: IdeaSource[]; status: (typeof STATUSES)[number]; postId?: string; createdAt: string;
  /** Loại bài và kênh chủ chọn; ý cũ không có thì là Bài + ảnh lên Facebook. */
  contentType?: ContentType;
  channels?: Channel[];
  /** Đang ở hội đồng AI: lịch tự động không viết bài từ ý này. */
  reviewSessionId?: string;
  /** Ý của lĩnh vực mặc định không ghi trường này. */
  fieldId?: string;
}
export type IdeaInput = Omit<Idea, "id" | "status" | "createdAt" | "fieldId">;

function store(): Idea[] {
  const db = getDb();
  return (db.ideas ||= []);
}

export function words(text: string): Set<string> {
  const plain = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  return new Set(plain.split(/[^a-z0-9]+/).filter(Boolean));
}

function sameTitle(a: Set<string>, b: Set<string>): boolean {
  const small = Math.min(a.size, b.size);
  if (!small) return false;
  return [...a].filter((w) => b.has(w)).length / small >= 0.7;
}

export function listIdeas(status?: Idea["status"]): Idea[] {
  return store().filter((i) => inCurrentField(i) && (!status || i.status === status));
}

/** Mọi lĩnh vực: việc chạy nền tìm ý theo mã rồi mới biết nó thuộc đâu. */
export function findIdea(ideaId: string): Idea | undefined {
  return store().find((i) => i.id === ideaId);
}

export function addIdeas(input: IdeaInput[], now = Date.now()): { added: Idea[]; duplicates: number } {
  const list = store();
  const recent = list.filter((i) => inCurrentField(i) && now - Date.parse(i.createdAt) <= DUPLICATE_WINDOW_MS).map((i) => words(i.title));
  const added: Idea[] = [];
  let duplicates = 0;
  for (const raw of input) {
    const title = String(raw.title || "").trim();
    const sources = (raw.sources || []).filter((s) => SOURCE_KINDS.includes(s?.kind) && s.ref);
    if (!title || !sources.length || !CATEGORY_KEYS.includes(raw.category)) continue;
    const key = words(title);
    if (recent.some((r) => sameTitle(r, key))) { duplicates++; continue; }
    recent.push(key);
    added.push({
      id: id("idea"), title, angle: String(raw.angle || "").trim(), why: String(raw.why || "").trim(),
      category: raw.category, sources, status: "new", createdAt: new Date(now).toISOString(), ...fieldStamp(),
    });
  }
  list.push(...added);
  trim(list);
  if (added.length) saveDb();
  return { added, duplicates };
}

/** Mỗi lĩnh vực giữ tối đa MAX_IDEAS: bỏ `dropped` cũ trước, rồi ý cũ khác; không bao giờ bỏ `picked`. */
function trim(list: Idea[]) {
  let held = list.filter(inCurrentField).length;
  while (held > MAX_IDEAS) {
    let at = list.findIndex((i) => inCurrentField(i) && i.status === "dropped");
    if (at < 0) at = list.findIndex((i) => inCurrentField(i) && i.status !== "picked");
    if (at < 0) return;
    list.splice(at, 1);
    held--;
  }
}

export function updateIdea(ideaId: string, patch: { status?: Idea["status"]; title?: string; angle?: string; postId?: string; reviewSessionId?: string; contentType?: unknown; channels?: unknown }): Idea {
  const idea = findIdea(ideaId);
  if (!idea) throw new Error("không tìm thấy ý tưởng");
  if (patch.status !== undefined && !STATUSES.includes(patch.status)) throw new Error("trạng thái không hợp lệ");
  if (patch.title !== undefined && !String(patch.title).trim()) throw new Error("tiêu đề đang trống");
  const contentChanged = patch.contentType !== undefined || patch.channels !== undefined;
  if (contentChanged && idea.reviewSessionId) throw new Error("ý đang ở hội đồng, không đổi loại bài được");
  if (contentChanged) Object.assign(idea, readContent(patch.contentType ?? contentOf(idea).contentType, patch.channels));
  if (patch.status !== undefined) idea.status = patch.status;
  if (patch.title !== undefined) idea.title = String(patch.title).trim();
  if (patch.angle !== undefined) idea.angle = String(patch.angle).trim();
  if (patch.postId !== undefined) idea.postId = patch.postId;
  if (patch.reviewSessionId !== undefined) idea.reviewSessionId = patch.reviewSessionId || undefined;
  saveDb();
  return idea;
}
