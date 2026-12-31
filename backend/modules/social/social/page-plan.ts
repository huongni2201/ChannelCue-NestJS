/** Lấp lịch 7 ngày cho một Facebook Page từ ý tưởng đã chọn. Mọi bài vào trạng thái `review`. */
import { maskPhones } from "./leads.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { asError } from "../../../infrastructure/errors.js";
import { currentFieldId, fieldSettings, hasField, listFields, runInField } from "../../../infrastructure/fields.js";
import { askWebChat, resolveTextPurpose } from "../ai/webchat/run.js";
import { context } from "../ai/javis.js";
import { tourPriceBlock } from "../../chat-hub/public-api.mjs";
import { bestTime, nextSlot } from "../analytics/best-time.js";
import { registerTicker } from "../queue/tasks.js";
import { createPost } from "./posts.js";
import { targetsProblem } from "./page-fields.js";
import { facebookPostRules } from "./facebook-post-rules.js";
import { queuePostImages } from "./post-images.js";
import { slotBusy } from "./evergreen.js";
import { contentOf } from "../../../../shared/post-content.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";
import { listIdeas, updateIdea, CATEGORY_KEYS, type Idea, type IdeaCategory } from "./ideas.js";

const DAYS = 7;
const RATIO: Record<IdeaCategory, number> = { "huu-ich": 4, "cau-chuyen": 3, "tuong-tac": 2, "ban-hang": 1 };
/** Lĩnh vực đang soạn lịch. */
const busy = new Set<string>();

interface PlanTarget { accountId: string; type: "page"; targetId: string; targetName: string }
/** `images`: số ảnh AI mỗi bài. */
interface PagePlan { enabled: boolean; target: PlanTarget | null; images: 0 | 1 | 4; lastError?: string }

export function pagePlan(): PagePlan {
  const plan: PagePlan = (fieldSettings().pagePlan ||= { enabled: false, target: null });
  plan.images ??= 1; // kế hoạch lưu trước khi có ảnh
  return plan;
}

export function savePagePlan(input: { enabled?: unknown; target?: Partial<PlanTarget> | null; images?: unknown }): PagePlan {
  const plan = pagePlan();
  const t = input.target === undefined ? plan.target : input.target;
  const target: PlanTarget | null = t?.accountId && t.targetId
    ? { accountId: String(t.accountId), type: "page", targetId: String(t.targetId), targetName: String(t.targetName || "") }
    : null;
  const enabled = input.enabled === undefined ? plan.enabled : input.enabled === true;
  if (enabled && !target) throw new Error("chọn Page trước khi bật");
  // Tắt lịch mà không đổi Page thì luôn được.
  const wrongPage = target && (enabled || input.target !== undefined) ? targetsProblem([target], currentFieldId()) : "";
  if (wrongPage) throw new Error(wrongPage);
  const images = input.images ?? plan.images;
  if (images !== 0 && images !== 1 && images !== 4) throw new Error("số ảnh mỗi bài phải là 0, 1 hoặc 4");
  Object.assign(plan, { enabled, target, images, lastError: "" });
  saveDb();
  return plan;
}

export const targetKey = (t: PlanTarget) => `${t.accountId}:page:${t.targetId}`;

export function targetExists(t: PlanTarget): boolean {
  const account = getDb().accounts.find((a) => a.id === t.accountId);
  if (!account) return false;
  const pages: { id: string }[] | undefined = account.pagesCache?.pages;
  return !pages?.length || pages.some((p) => String(p.id) === t.targetId);
}

export function pickNextIdea(ideas: Idea[], recent: IdeaCategory[]): Idea | null {
  const last = recent.slice(0, 10);
  const lack = (c: IdeaCategory) => RATIO[c] / 10 - last.filter((x) => x === c).length / (last.length || 1);
  // Lịch chỉ tự làm được bài kèm ảnh AI; loại khác cần chủ đưa video hoặc chọn kênh đăng tay.
  const picked = ideas.filter((i) => i.status === "picked" && !i.reviewSessionId && contentOf(i).contentType === "photo");
  picked.sort((a, b) => lack(b.category) - lack(a.category) || a.createdAt.localeCompare(b.createdAt));
  return picked[0] || null;
}

function recentCategories(): IdeaCategory[] {
  const byId = new Map(listIdeas().map((i) => [i.id, i.category]));
  return (getDb().posts || [])
    .filter((p: { ideaId?: string }) => p.ideaId && byId.has(p.ideaId))
    .sort((a: { scheduledAt: string }, b: { scheduledAt: string }) => String(b.scheduledAt).localeCompare(String(a.scheduledAt)))
    .map((p: { ideaId: string }) => byId.get(p.ideaId)!)
    .filter((c: IdeaCategory) => CATEGORY_KEYS.includes(c));
}

function writePrompt(idea: Idea) {
  return [
    "Viết một bài đăng Facebook tiếng Việt từ ý tưởng sau.",
    "Viết hoàn toàn bằng lời mới, không chép câu nào.",
    facebookPostRules(),
    context(),
    tourPriceBlock(),
    `Tiêu đề: ${idea.title}\nGóc viết: ${idea.angle}\nVì sao: ${idea.why}`,
    idea.sources?.length && `Nguồn của ý tưởng (số liệu, chính sách chỉ được lấy đúng như ở đây, hồ sơ hoặc bảng giá trên):\n${idea.sources.map((x) => `- ${maskPhones(x.text).slice(0, 500)}`).join("\n")}`,
    "Chỉ trả về nội dung bài viết, không thêm lời dẫn hay giải thích.",
  ].filter(Boolean).join("\n\n");
}

/** Ngày (tính từ mai) chưa có bài nào cho đích này, kể cả bài nháp hoặc chờ duyệt. */
function emptyDays(t: PlanTarget, now: Date): Date[] {
  const key = targetKey(t);
  const taken = new Set((getDb().posts || [])
    .filter((p: { status?: string; rejected?: boolean; scheduledAt?: string; targets?: { accountId?: string; type?: string; targetId?: string }[] }) =>
      p.scheduledAt && !(p.status === "draft" && p.rejected) && p.targets?.some((x) => `${x.accountId}:${x.type}:${x.targetId}` === key))
    .map((p: { scheduledAt: string }) => new Date(p.scheduledAt).toDateString()));
  return Array.from({ length: DAYS }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1))
    .filter((day) => !taken.has(day.toDateString()));
}

/** Ngày cuối cùng còn liền mạch có bài, tính từ mai; null = mai chưa có. */
export function coveredUntil(now = new Date()): string | null {
  const t = pagePlan().target;
  if (!t) return null;
  const empty = new Set(emptyDays(t, now).map((d) => d.toDateString()));
  let last: Date | null = null;
  for (let i = 1; i <= DAYS; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (empty.has(day.toDateString())) break;
    last = day;
  }
  return last?.toISOString() ?? null;
}

export async function fillCalendar(now = new Date(), deps: { ask: typeof askWebChat; queueImages?: typeof queuePostImages } = { ask: askWebChat }): Promise<{ created: number; missingIdeas: number }> {
  const plan = pagePlan();
  const t = plan.target;
  const field = currentFieldId();
  if (busy.has(field) || !plan.enabled || !t) return { created: 0, missingIdeas: 0 };
  if (!targetExists(t)) {
    plan.enabled = false;
    plan.lastError = "Page hoặc tài khoản đích không còn, đã tắt lập lịch";
    saveDb();
    log("error", plan.lastError);
    return { created: 0, missingIdeas: 0 };
  }
  busy.add(field);
  try {
    const [hour] = (await bestTime("facebook", t.targetId)).hours;
    const days = emptyDays(t, now);
    let created = 0;
    for (const day of days) {
      const idea = pickNextIdea(listIdeas("picked"), recentCategories());
      if (!idea) break;
      const reply = await deps.ask(writePrompt(idea), { purpose: resolveTextPurpose("write"), task: "post-scheduled", timeoutMs: 180_000 });
      // Chủ có thể tắt lập lịch hoặc đổi Page trong lúc AI đang viết.
      if (!pagePlan().enabled || targetKey(pagePlan().target!) !== targetKey(t)) break;
      // Trong lúc viết, chủ có thể đã đưa ý này vào hội đồng hoặc bỏ ý.
      if (idea.reviewSessionId || idea.status !== "picked") continue;
      const content = reply.text.trim();
      if (!content) throw new Error("AI trả bài trống");
      day.setHours(hour, 0, 0, 0);
      const post = createPost({ content, targets: [t], status: "review", scheduledAt: day.toISOString(), source: "idea", ...(plan.images ? { contentType: "photo" } : {}) });
      Object.assign(post, { ideaId: idea.id });
      updateIdea(idea.id, { status: "used", postId: post.id });
      created++;
      if (plan.images) void (deps.queueImages ?? queuePostImages)(post.id, plan.images);
    }
    return { created, missingIdeas: days.length - created };
  } finally {
    busy.delete(field);
  }
}

/** Bài duyệt muộn: khung giờ trống kế tiếp, để nhiều bài không đăng dồn. */
export async function nextFreeSlot(post: { targets?: { accountId?: string; type?: string; targetId?: string }[] }, now = new Date()): Promise<string> {
  const t = post.targets?.[0];
  const { hours } = await bestTime("facebook", t?.targetId || "");
  const key = `${t?.accountId || ""}:${t?.type || "profile"}:${t?.targetId || ""}`;
  let slot = nextSlot(hours, now);
  for (let i = 0; i < 60 && slotBusy(getDb().posts || [], key, slot.getTime()); i++) slot = nextSlot(hours, slot);
  return slot.toISOString();
}

/** Lần lượt từng lĩnh vực; một lịch lỗi không chặn lịch khác. */
export async function pagePlanTick(now = new Date(), deps?: Parameters<typeof fillCalendar>[1]): Promise<void> {
  for (const { id, name } of listFields()) {
    if (!hasField(id)) continue; // bị xoá giữa lượt chạy
    await runInField(id, () => fillCalendar(now, deps).catch((caught) => {
      const message = asError(caught).message;
      log("error", `Lập lịch Page${id === DEFAULT_FIELD_ID ? "" : ` (${name})`}: ${message}`);
      if (!hasField(id)) return;
      pagePlan().lastError = message;
      saveDb();
    }));
  }
}

export function startPagePlan(): void {
  registerTicker("page-plan", 6 * 3_600_000, () => pagePlanTick());
}
