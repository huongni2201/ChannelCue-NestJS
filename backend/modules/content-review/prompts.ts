// Lời gửi cho từng lượt của hội đồng và cách đọc câu trả lời. Chỉ xử lý chữ, không gọi AI.
import { z } from "zod";
import { tourPriceBlock } from "../chat-hub/public-api.mjs";
import { NO_INVENT_RULE } from "../../infrastructure/business-profile-text.js";
import { id } from "../../infrastructure/util.js";
import { contentRules, contentTask, context, dataBlock, VN_PHONE } from "../social/public-api.js";
import {
  AI_LABELS, OWNER_LABEL, PLAN_KEYS, PLAN_LABELS, ROLE_LABELS, STEP_LABELS, versionText,
  type Finding, type PlanFields, type Response, type ReviewAI, type ReviewSession, type ReviewTurn, type ReviewVersion, type Role, type Step,
} from "../../../shared/content-review.js";
import { squash } from "../../../shared/review-rulings.js";
import { contentLabel, contentOf } from "../../../shared/post-content.js";

export interface Snapshot { session: ReviewSession; versions: ReviewVersion[]; turns: ReviewTurn[] }

export type Task =
  | { kind: "write" } | { kind: "review" }
  | { kind: "revise"; findings: Finding[] }
  | { kind: "check"; findings: Finding[]; responses: Response[] }
  | { kind: "upgrade"; findings: Finding[] }
  | { kind: "compare"; a: string; b: string }
  | { kind: "ask"; question: string };

export const MAX_CONTENT = 10_000;
const MAX_FINDINGS = 20;
/** Số tin gần nhất gửi kèm khi một AI trả lời chủ kênh. */
const RECENT_MESSAGES = 10;

export const versionOf = (view: Snapshot, step: Step) => view.versions.find((v) => v.id === view.session.steps[step].versionId);

/** Ý đã bị bác. Ghế góp ý chỉ thấy ý của chính mình, Chuyên viên nội dung thấy hết. */
const rejectedFindings = (view: Snapshot, role: Role): Finding[] =>
  view.turns.filter((t) => role === "maker" || t.role === role).flatMap((t) => t.findings)
    .filter((f) => view.session.rulings[f.id] === "reject" && f.quote);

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
  maker: "Bạn là Chuyên viên nội dung: viết và sửa bài, trả lời từng góp ý của đồng nghiệp.",
  audience: "Bạn là Chăm sóc khách hàng: hiểu người theo dõi kênh nhất nhóm. Đọc bài như một khách đang lướt điện thoại, soi câu mở, đoạn dễ chán, nhịp đọc và lời mời.",
  critic: "Bạn là Kiểm duyệt nội dung: người ký duyệt cuối trước khi trình giám đốc, soi mục tiêu, dữ kiện thiếu nguồn và chỗ thiếu thuyết phục.",
};

/** Điều người góp ý cần biết để không đòi bài dài hay kịch bản cho một caption. */
const CONTENT_NOTE = {
  video: "Bản nội dung là caption ngắn dưới 150 ký tự kèm hashtag, video làm riêng: không đòi viết dài hay thêm kịch bản.",
  "post-video": "Bản nội dung là bài viết đi kèm một video, video làm riêng.",
  album: "Bản nội dung là bài viết đi kèm nhiều ảnh, ảnh chọn riêng.",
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

/** Lời nhắn hiện trong khung chat. Chỉ để đọc: mọi quyết định vẫn dựa vào phần có cấu trúc. */
const SAY = "nhắn cả nhóm 1-2 câu";
const SAY_RULE = "say là tin nhắn trong nhóm chat công ty: xưng mình, gọi chủ kênh là sếp, nói thẳng kết luận của bạn, lịch sự, không khen xã giao, không nêu điều gì chưa có ở phần còn lại. reason và suggestion cũng viết như đang nói với đồng nghiệp, ngắn gọn.";

const findingsFormat = (levels: string) => [
  "Chỉ trả về JSON, không kèm chữ nào khác:",
  `{"say":"${SAY}","findings":[{"level":"${levels}","quote":"câu trích nguyên văn từ bản đang xét","reason":"vì sao","suggestion":"đề xuất sửa"}]}`,
  SAY_RULE,
  "quote phải chép đúng từng chữ một câu có trong bản đang xét, không để trống. Góp ý về thứ còn thiếu thì chép câu gần chỗ cần thêm nhất.",
].join("\n");

const findingList = (session: ReviewSession, findings: Finding[]) => findings.map((f) =>
  `[${f.id}] ${f.level}${session.rulings[f.id] === "accept" ? " (chủ kênh đồng ý, phải sửa)" : ""}: “${f.quote}” | Lý do: ${f.reason} | Đề xuất: ${f.suggestion}`).join("\n");

function taskText(session: ReviewSession, role: Role, task: Task, hide: (text: string) => string): string {
  const content = contentOf(session.snapshot);
  if (task.kind === "write") return `Viết ${contentTask(content)} theo kế hoạch đã chốt.\n${hide(contentRules(content))}\nChỉ trả về bài viết, không lời dẫn.`;
  if (task.kind === "ask") return `Chủ kênh vừa nhắn: ${hide(task.question)}\nBước ${STEP_LABELS[session.step]} ${session.steps[session.step].status === "locked" ? "đã chốt" : "chưa chốt"}. Lượt này chỉ trả lời, bài chưa đổi: không nói là đã sửa.\nTrả lời như nhắn tin trong nhóm: thẳng, tối đa 3 câu, xưng mình, gọi chủ kênh là sếp, bằng tiếng Việt, không cần JSON.\nSếp đã thấy bài bên cạnh: không chép lại bài hay cả đoạn, chỉ gọi tên bản (V1, V2…), trừ khi sếp bảo gửi lại. Chữ thuần, không dùng markdown.`;
  if (task.kind === "upgrade") return [
    dataBlock("Ý của đồng nghiệp để bài hay hơn", hide(findingList(session, task.findings))),
    [
      "Bản đang xét đã qua kiểm. Chọn ý nào làm bài hay hơn thật và chỉ viết lại đúng câu được trích trong ý đó, ý còn lại bỏ qua. App giữ nguyên từng chữ phần còn lại. Không thêm dữ kiện không có nguồn.",
      hide(contentRules(content)),
      "Chỉ trả về JSON:",
      `{"say":"${SAY}","edits":[{"id":"mã ý","replace":"chữ thay cho đúng câu đã trích, để rỗng nếu bỏ câu đó"}]}`,
      SAY_RULE,
    ].join("\n"),
  ].join("\n\n");
  if (task.kind === "compare") return [
    dataBlock("Bản A", hide(task.a)),
    dataBlock("Bản B", hide(task.b)),
    [
      "Hai bản của cùng một bài, bạn không biết bản nào viết trước. Theo góc nhìn vai của bạn, chọn bản nên đăng. Ngang nhau thì chọn bản gọn hơn.",
      "Chỉ trả về JSON, không kèm chữ nào khác:",
      '{"say":"lý do chọn, 1 câu","pick":"A|B","findings":[{"quote":"câu nguyên văn trong bản bạn chọn","reason":"vì sao không được đăng","suggestion":"đề xuất sửa"}]}',
      "findings chỉ ghi lỗi chặn đăng của bản bạn chọn (bịa dữ kiện, trái chỉ đạo, trái kế hoạch), không có thì để [].",
      "say là tin nhắn trong nhóm chat công ty: xưng mình, không nhắc chữ A hay B.",
    ].join("\n"),
  ].join("\n\n");
  if (task.kind === "review") return [
    "Đọc bản đang xét và quyết định: đồng ý, hay còn chỗ phải sửa. Đồng ý là kết quả bình thường, không cố tìm lỗi cho có.",
    ...(role === "maker" ? [] : [`Tự trả lời từng câu dưới đây, câu nào không đạt thì thành một góp ý. Câu không hợp với bản đang xét thì bỏ qua:\n${REVIEW_CHECKS[role]}`]),
    "Nêu hết các ý quan trọng ngay lần này, nặng nhất trước, vì lần sau chỉ kiểm lại các ý đó. Khác biệt về sở thích thì để note.",
    findingsFormat("block|fix|note"),
    // Bài viết đã đạt vẫn xin ý làm hay hơn: lượt nâng bản dùng các ghi chú này, không tốn thêm lượt hỏi.
    `block: không nên đăng nếu chưa sửa. fix: nên sửa. note: ghi chú. ${session.step === "content" && role !== "maker"
      ? "Dù bản đã đạt, thêm 1-2 ý note làm bài hay hơn hẳn. Đồng ý thì không để ý block hay fix nào."
      : "Đồng ý thì để findings là []."}`,
  ].join("\n");
  if (task.kind === "check") {
    const answers = task.responses.map((r) => `[${r.id}] ${r.decision}: ${r.reason}`).join("\n");
    return [
      dataBlock("Các ý đã nêu ở bản trước", hide(findingList(session, task.findings))),
      ...(answers ? [dataBlock("Trả lời của Chuyên viên nội dung", hide(answers))] : []),
      [
        "Đối chiếu bản đang xét với các ý trên để hội đồng đi tới đồng thuận. Không soi lại từ đầu, không nêu ý mới về phần không đổi.",
        "Chuyên viên nội dung bác có lý do hợp lý thì chấp nhận. Đã sửa đủ dùng thì đồng ý, dù chưa đúng cách bạn đề xuất.",
        findingsFormat("block|note"),
        'block: chỉ khi ý cũ chưa xử lý, lỗi mới do sửa, hoặc trái chỉ đạo của chủ kênh, và nặng tới mức không nên đăng. Còn lại là note. Đồng ý thì để findings là [].',
      ].join("\n"),
    ].join("\n\n");
  }
  const shape = session.step === "plan"
    ? `"plan":{${PLAN_KEYS.map((key) => `"${key}":"${PLAN_LABELS[key]}"`).join(",")}}`
    : '"content":"toàn bộ bài viết mới"';
  return [
    dataBlock("Các ý cần xử lý", hide(findingList(session, task.findings))),
    "Nhận hoặc bác từng ý theo mã, kèm lý do, rồi viết bản mới. Chỉ trả về JSON:",
    `{"say":"${SAY}","responses":[{"id":"mã ý","decision":"accept|reject","reason":"vì sao"}],${shape}}`,
    SAY_RULE,
  ].join("\n");
}

/** Các tin trước tin đang trả lời, để AI hiểu câu nối tiếp. */
const recentChat = (turns: ReviewTurn[]) => turns
  .filter((t) => (t.kind === "say" || t.kind === "ask") && t.status === "done").slice(-RECENT_MESSAGES - 1, -1)
  .map((t) => `${t.role ? `${ROLE_LABELS[t.role]} (${AI_LABELS[t.author as ReviewAI]})` : OWNER_LABEL}: ${t.reply}`).join("\n");

/** `show` trả số điện thoại đã che vào câu trả lời của đúng lời gửi này. */
export function buildReviewPrompt(view: Snapshot, role: Role, task: Task): { prompt: string; show: (text: string) => string } {
  const { session, turns } = view;
  const step = session.step;
  const state = session.steps[step];
  const { hide, show } = phoneMask(view);
  const block = (label: string, text: string) => dataBlock(label, hide(text));
  const said = turns.filter((t) => t.author === "owner" && t.kind === "say").map((t) => `- ${t.reply}`);
  const business = context();
  const tours = tourPriceBlock();
  const content = contentOf(session.snapshot);
  const sources = session.snapshot.sources ?? [];
  const plan = step === "content" ? versionOf(view, "plan") : undefined;
  const current = versionOf(view, step);
  const rejected = rejectedFindings(view, role);
  const chat = task.kind === "ask" ? recentChat(turns) : "";
  // Chấm mù: không đưa bản đang xét hay ý đã bác, vì cả hai đều lộ bản nào cũ.
  const blind = task.kind === "compare";
  const parts = [
    "Bạn làm trong nhóm nội dung của một công ty, đang bàn một bài đăng với đồng nghiệp trong nhóm chat. Chủ kênh là giám đốc và quyết định cuối cùng, bạn chỉ đề xuất.",
    ROLE_TASKS[role],
    ...(content.contentType === "photo" ? [] : [`Loại bài: ${contentLabel(content)}. ${CONTENT_NOTE[content.contentType]}`]),
    NO_INVENT_RULE,
    "Chỉ trả lời bằng chữ: không dùng công cụ, không chạy lệnh, không mở đường dẫn.",
    ...(session.directives.length ? [hide([
      "Chỉ đạo của chủ kênh, bắt buộc làm theo (hai chỉ đạo trái nhau thì theo cái sau):",
      ...session.directives.map((d) => `- ${d.text}`),
      "Chỉ đạo nào dẫn tới dữ kiện không có nguồn thì cảnh báo một lần rồi vẫn làm theo.",
    ].join("\n"))] : []),
    ...(said.length ? [hide(["Chủ kênh nói trong cuộc thảo luận:", ...said].join("\n"))] : []),
    ...(business ? [block("Thông tin của kênh", business)] : []),
    ...(tours ? [hide(tours)] : []),
    ...(sources.length ? [block("Nguồn của ý tưởng", sources.join("\n"))] : []),
    ...(plan ? [block("Kế hoạch đã chốt", versionText("plan", plan.content))] : []),
    ...(current && !blind ? [block(`Bản đang xét (V${current.n})`, versionText(step, current.content))] : []),
    ...(state.protected.length ? [block("Đoạn chủ kênh đã khóa, giữ nguyên từng chữ", state.protected.join("\n"))] : []),
    ...(rejected.length && !blind ? [block("Chủ kênh đã bác các ý sau, không nêu lại và không sửa theo", rejected.map((f) => `“${f.quote}” | ${f.reason}`).join("\n"))] : []),
    ...(chat ? [block("Tin nhắn trước đó trong nhóm", chat)] : []),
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

const comparison = z.object({
  say: short.default(""), pick: z.enum(["A", "B"]),
  findings: z.array(z.object({ quote: short.default(""), reason: short.default(""), suggestion: short.default("") })).default([]),
});

/** Phiếu chấm mù. `findings` là lỗi chặn của bản được chọn, câu trích đối chiếu với `content`. */
export function parseCompare(reply: string, show: (text: string) => string, content: string): { pick: "A" | "B"; say: string; findings: Finding[] } {
  const { pick, say, findings } = readJson(reply, comparison);
  const text = squash(content);
  return {
    pick, say: show(say),
    findings: findings.slice(0, MAX_FINDINGS).map((f) => {
      const quote = show(f.quote);
      return { id: id("find"), level: "block", quote, reason: show(f.reason), suggestion: show(f.suggestion), quoteOk: !!squash(quote) && text.includes(squash(quote)) };
    }),
  };
}

function keepProtected(view: Snapshot, content: string): void {
  const step = view.session.step;
  const text = squash(versionText(step, content));
  const lost = view.session.steps[step].protected.find((passage) => !text.includes(squash(passage)));
  if (lost) throw new Error(`Bản mới làm đổi đoạn đã khóa “${lost}” nên không được nhận`);
}

const upgrade = z.object({ edits: z.array(z.object({ id: short, replace: short })) });

/** Bản nâng cấp: chỉ thay đúng câu mà từng ý đã trích, phần còn lại giữ từng chữ. Mã lạ thì bỏ qua. */
export function parseUpgrade(reply: string, view: Snapshot, show: (text: string) => string, ideas: Finding[]): string {
  let content = versionOf(view, "content")!.content;
  for (const edit of readJson(reply, upgrade).edits) {
    const words = ideas.find((f) => f.id === edit.id)?.quote.trim().split(/\s+/);
    if (!words) continue;
    const quoted = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
    content = content.replace(quoted, () => show(edit.replace));
  }
  content = content.replace(/\n{3,}/g, "\n\n").trim();
  if (!content || content.length > MAX_CONTENT) throw new Error("Bản mới trống hoặc quá dài nên không được nhận");
  keepProtected(view, content);
  return content;
}

/** Bản mới của Chuyên viên nội dung. Ném lỗi nếu làm đổi đoạn chủ kênh đã khóa. */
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
  keepProtected(view, result.content);
  return result;
}
