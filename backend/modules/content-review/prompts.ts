// Lời gửi cho từng lượt của hội đồng và cách đọc câu trả lời. Chỉ xử lý chữ, không gọi AI.
import { z } from "zod";
import { NO_INVENT_RULE } from "../../infrastructure/business-profile-text.js";
import { id } from "../../infrastructure/util.js";
import { context, dataBlock, facebookPostRules, VN_PHONE } from "../social/public-api.js";
import {
  PLAN_KEYS, PLAN_LABELS, versionText,
  type Finding, type PlanFields, type Response, type ReviewSession, type ReviewTurn, type ReviewVersion, type Role, type Step,
} from "../../../shared/content-review.js";

export interface Snapshot { session: ReviewSession; versions: ReviewVersion[]; turns: ReviewTurn[] }

export type Task =
  | { kind: "write" } | { kind: "review" }
  | { kind: "revise"; findings: Finding[] }
  | { kind: "check"; findings: Finding[]; responses: Response[] }
  | { kind: "ask"; question: string };

export const MAX_CONTENT = 10_000;
const MAX_FINDINGS = 20;

export const versionOf = (view: Snapshot, step: Step) => view.versions.find((v) => v.id === view.session.steps[step].versionId);

/** So chữ mà không vướng khác biệt khoảng trắng và cách ghép dấu. */
export const squash = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();

export const rejectedQuotes = (view: Snapshot): string[] =>
  view.turns.flatMap((t) => t.findings).filter((f) => view.session.rulings[f.id] === "reject" && f.quote).map((f) => f.quote);

/** Che SĐT, mỗi số một ký hiệu để trả lại đúng số. Số thứ tự theo lúc gặp: muốn trả lại thì dựng đúng lời gửi đó. */
export function phoneMask(view: Snapshot) {
  const phones: string[] = [];
  const tag = (i: number) => (i ? `[SĐT ${i + 1}]` : "[SĐT]");
  const hide = (text: string) => text.replace(VN_PHONE, (phone) => {
    const found = phones.indexOf(phone);
    return tag(found >= 0 ? found : phones.push(phone) - 1);
  });
  const show = (text: string) => phones.reduce((out, phone, i) => out.replaceAll(tag(i), phone), text);
  const step = view.session.step;
  const current = versionOf(view, step);
  if (current) hide(versionText(step, current.content));
  const plan = step === "content" ? versionOf(view, "plan") : undefined;
  if (plan) hide(versionText("plan", plan.content));
  return { hide, show };
}

const ROLE_TASKS: Record<Role, string> = {
  maker: "Bạn là Người làm: viết và sửa nội dung, trả lời từng góp ý.",
  audience: "Bạn là Khán giả: người theo dõi kênh đang lướt điện thoại, soi câu mở, đoạn dễ chán, nhịp đọc và lời mời.",
  critic: "Bạn là Phản biện: người kiểm trước khi đăng, soi mục tiêu, dữ kiện thiếu nguồn và chỗ thiếu thuyết phục.",
};

/** Câu hỏi đạt/không đạt của lượt đọc đầu; lượt kiểm lại chỉ xét ý đã nêu. */
const REVIEW_CHECKS: Record<Exclude<Role, "maker">, string> = {
  audience: [
    "1. Đọc riêng câu đầu có biết bài nói về chuyện gì và muốn đọc tiếp không?",
    "2. Có đoạn nào lặp ý, vòng vo hoặc dài quá 3 câu không?",
    "3. Có từ nào người ngoài ngành không hiểu không?",
    "4. Giọng bài có hợp với khách và giọng văn trong thông tin của kênh không?",
    "5. Đọc xong có biết đúng một việc nên làm tiếp không?",
  ].join("\n"),
  critic: [
    "1. Bài có phục vụ đúng mục tiêu và thông điệp trong kế hoạch không?",
    "2. Mỗi giá, con số, ưu đãi, cam kết có trong thông tin của kênh hoặc nguồn không? Không có thì để block.",
    "3. Có câu nào phạm mục không được nói hoặc hứa không? Có thì để block.",
    "4. Lợi ích chính có lý do hoặc chi tiết cụ thể đi kèm không?",
    "5. Có câu nào dễ bị hiểu sai, gây tranh cãi hoặc nói quá không?",
  ].join("\n"),
};

const findingsFormat = (levels: string) => [
  "Chỉ trả về JSON, không kèm chữ nào khác:",
  `{"findings":[{"level":"${levels}","quote":"câu trích nguyên văn từ bản đang xét","reason":"vì sao","suggestion":"đề xuất sửa"}]}`,
  "quote phải chép đúng từng chữ một câu có trong bản đang xét, không để trống. Góp ý về thứ còn thiếu thì chép câu gần chỗ cần thêm nhất.",
].join("\n");

const findingList = (session: ReviewSession, findings: Finding[]) => findings.map((f) =>
  `[${f.id}] ${f.level}${session.rulings[f.id] === "accept" ? " (chủ kênh đồng ý, phải sửa)" : ""}: “${f.quote}” | Lý do: ${f.reason} | Đề xuất: ${f.suggestion}`).join("\n");

function taskText(session: ReviewSession, role: Role, task: Task, hide: (text: string) => string): string {
  if (task.kind === "write") return `Viết bài đăng Facebook hoàn chỉnh theo kế hoạch đã chốt.\n${hide(facebookPostRules())}\nChỉ trả về bài viết, không lời dẫn.`;
  if (task.kind === "ask") return `Chủ kênh hỏi bạn: ${hide(task.question)}\nTrả lời ngắn, thẳng, bằng tiếng Việt, không cần JSON.`;
  if (task.kind === "review") return [
    "Đọc bản đang xét và quyết định: đồng ý, hay còn chỗ phải sửa. Đồng ý là kết quả bình thường, không cố tìm lỗi cho có.",
    ...(role === "maker" ? [] : [`Tự trả lời từng câu dưới đây, câu nào không đạt thì thành một góp ý. Câu không hợp với bản đang xét thì bỏ qua:\n${REVIEW_CHECKS[role]}`]),
    "Nêu hết các ý quan trọng ngay lần này, nặng nhất trước, vì lần sau chỉ kiểm lại các ý đó. Khác biệt về sở thích thì để note.",
    findingsFormat("block|fix|note"),
    'block: không nên đăng nếu chưa sửa. fix: nên sửa. note: ghi chú. Đồng ý thì trả {"findings":[]}.',
  ].join("\n");
  if (task.kind === "check") {
    const answers = task.responses.map((r) => `[${r.id}] ${r.decision}: ${r.reason}`).join("\n");
    return [
      dataBlock("Các ý đã nêu ở bản trước", hide(findingList(session, task.findings))),
      ...(answers ? [dataBlock("Trả lời của Người làm", hide(answers))] : []),
      [
        "Đối chiếu bản đang xét với các ý trên để hội đồng đi tới đồng thuận. Không soi lại từ đầu, không nêu ý mới về phần không đổi.",
        "Người làm bác có lý do hợp lý thì chấp nhận. Đã sửa đủ dùng thì đồng ý, dù chưa đúng cách bạn đề xuất.",
        findingsFormat("block|note"),
        'block: chỉ khi ý cũ chưa xử lý, lỗi mới do sửa, hoặc trái chỉ đạo của chủ kênh, và nặng tới mức không nên đăng. Còn lại là note. Đồng ý thì trả {"findings":[]}.',
      ].join("\n"),
    ].join("\n\n");
  }
  const shape = session.step === "plan"
    ? `"plan":{${PLAN_KEYS.map((key) => `"${key}":"${PLAN_LABELS[key]}"`).join(",")}}`
    : '"content":"toàn bộ bài viết mới"';
  return [
    dataBlock("Các ý cần xử lý", hide(findingList(session, task.findings))),
    "Nhận hoặc bác từng ý theo mã, kèm lý do, rồi viết bản mới. Chỉ trả về JSON:",
    `{"responses":[{"id":"mã ý","decision":"accept|reject","reason":"vì sao"}],${shape}}`,
  ].join("\n");
}

/** `show` trả số điện thoại đã che vào câu trả lời của đúng lời gửi này. */
export function buildReviewPrompt(view: Snapshot, role: Role, task: Task): { prompt: string; show: (text: string) => string } {
  const { session, turns } = view;
  const step = session.step;
  const state = session.steps[step];
  const { hide, show } = phoneMask(view);
  const block = (label: string, text: string) => dataBlock(label, hide(text));
  const said = turns.filter((t) => t.author === "owner" && t.kind === "say").map((t) => `- ${t.reply}`);
  const business = context();
  const sources = session.snapshot.sources ?? [];
  const plan = step === "content" ? versionOf(view, "plan") : undefined;
  const current = versionOf(view, step);
  const rejected = rejectedQuotes(view);
  const parts = [
    "Bạn ở trong hội đồng AI góp ý cho một bài đăng của chủ kênh. Chủ kênh quyết định cuối cùng, bạn chỉ đề xuất.",
    ROLE_TASKS[role],
    NO_INVENT_RULE,
    "Chỉ trả lời bằng chữ: không dùng công cụ, không chạy lệnh, không mở đường dẫn.",
    ...(session.directives.length ? [hide([
      "Chỉ đạo của chủ kênh, bắt buộc làm theo (hai chỉ đạo trái nhau thì theo cái sau):",
      ...session.directives.map((d) => `- ${d.text}`),
      "Chỉ đạo nào dẫn tới dữ kiện không có nguồn thì cảnh báo một lần rồi vẫn làm theo.",
    ].join("\n"))] : []),
    ...(said.length ? [hide(["Chủ kênh nói trong cuộc thảo luận:", ...said].join("\n"))] : []),
    ...(business ? [block("Thông tin của kênh", business)] : []),
    ...(sources.length ? [block("Nguồn của ý tưởng", sources.join("\n"))] : []),
    ...(plan ? [block("Kế hoạch đã chốt", versionText("plan", plan.content))] : []),
    ...(current ? [block(`Bản đang xét (V${current.n})`, versionText(step, current.content))] : []),
    ...(state.protected.length ? [block("Đoạn chủ kênh đã khóa, giữ nguyên từng chữ", state.protected.join("\n"))] : []),
    ...(rejected.length ? [block("Chủ kênh đã bác ý ở các câu sau, không nêu lại", rejected.join("\n"))] : []),
    taskText(session, role, task, hide),
  ];
  return { prompt: parts.join("\n\n"), show };
}

const short = z.string().max(2000);
const reviewSchema = z.object({
  findings: z.array(z.object({ level: z.enum(["block", "fix", "note"]), quote: short.default(""), reason: short, suggestion: short.default("") })),
});
const responses = z.array(z.object({ id: short, decision: z.enum(["accept", "reject"]), reason: short.default("") })).default([]);
const planRevision = z.object({
  responses,
  plan: z.object({ title: short, angle: short, audience: short, goal: short, measure: short, message: short, materials: short, keep: short }).partial(),
});
const contentRevision = z.object({ responses, content: z.string().trim().min(1).max(MAX_CONTENT) });

/** AI hay bọc JSON trong ``` hoặc thêm lời dẫn: lấy phần từ `{` đầu đến `}` cuối. */
function readJson<T>(reply: string, schema: z.ZodType<T>): T {
  let data: unknown;
  try {
    data = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
  } catch {
    throw new Error("AI không trả JSON đọc được; xem chữ gốc");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error(`JSON của AI sai dạng ở "${parsed.error.issues[0].path.join(".")}"; xem chữ gốc`);
  return parsed.data;
}

/** Lượt kiểm lại chỉ được chặn hoặc ghi chú: ý "nên sửa" mới thành ghi chú để tranh luận có điểm dừng. */
export function parseFindings(reply: string, view: Snapshot, show: (text: string) => string, kind: "review" | "check"): Finding[] {
  const step = view.session.step;
  const current = versionOf(view, step);
  const text = current ? squash(versionText(step, current.content)) : "";
  return readJson(reply, reviewSchema).findings.slice(0, MAX_FINDINGS).map((f) => {
    const quote = show(f.quote);
    return {
      id: id("find"), level: kind === "check" && f.level === "fix" ? "note" : f.level, quote, reason: show(f.reason), suggestion: show(f.suggestion),
      quoteOk: !!squash(quote) && text.includes(squash(quote)),
    };
  });
}

/** Bản mới của Người làm. Ném lỗi nếu làm đổi đoạn chủ kênh đã khóa. */
export function parseRevision(reply: string, view: Snapshot, show: (text: string) => string): { content: string; responses: Response[] } {
  const step = view.session.step;
  let result: { content: string; responses: Response[] };
  if (step === "plan") {
    const data = readJson(reply, planRevision);
    const next: PlanFields = JSON.parse(versionOf(view, "plan")!.content);
    for (const key of PLAN_KEYS) {
      const value = data.plan[key];
      if (value !== undefined) next[key] = show(value);
    }
    result = { content: JSON.stringify(next), responses: data.responses };
  } else {
    const data = readJson(reply, contentRevision);
    result = { content: show(data.content), responses: data.responses };
  }
  const text = squash(versionText(step, result.content));
  const lost = view.session.steps[step].protected.find((passage) => !text.includes(squash(passage)));
  if (lost) throw new Error(`Bản mới làm đổi đoạn đã khóa “${lost}” nên không được nhận`);
  return result;
}
