// Phần tính thuần của màn hội đồng. Import bằng đường dẫn tương đối để test chạy thẳng tệp nguồn.
import { isReview, raisedAgain } from "../../../../shared/review-rulings.ts";
import type { Directive, Finding, ReviewAI, ReviewTurn, ReviewVersion, ReviewView, Role, Step } from "@shared/content-review";

export function currentVersion(view: ReviewView, step: Step = view.session.step): ReviewVersion | undefined {
  return view.versions.find((v) => v.id === view.session.steps[step].versionId);
}

/** Ý góp cho bản đang xét: của vòng này, hoặc chủ kênh đã đồng ý. */
const turnsOnCurrent = ({ session, turns }: ReviewView) => turns.filter((t) =>
  t.step === session.step && t.versionId === session.steps[session.step].versionId && (t.status === "done" || t.status === "stale"));

export function openFindings(view: ReviewView): Finding[] {
  const { rulings } = view.session;
  const turns = turnsOnCurrent(view);
  // Mỗi ghế giữ ý ở lượt đọc được gần nhất của mình. Câu trích không khớp vẫn tính: chỉ không được tự sửa.
  const latest = new Map<Role | null, number>();
  for (const t of turns) if (t.status === "done" && isReview(t)) latest.set(t.role, Math.max(latest.get(t.role) ?? 0, t.round));
  return turns.flatMap((t) => t.findings.filter((f) => rulings[f.id] === "accept" || (
    t.status === "done" && t.round === latest.get(t.role) && rulings[f.id] !== "reject" && f.level !== "note"
    && !raisedAgain(rulings, view.turns, t, f))));
}

/** Ý máy chủ nhận để sửa: câu trích phải khớp, trừ khi chủ kênh đã đồng ý. */
export const fixable = (view: ReviewView) => openFindings(view).filter((f) => f.quoteOk || view.session.rulings[f.id] === "accept");

/** Vòng để xét bản này. Vòng mới nhất chạy trên bản khác (chủ kênh chọn lại bản cũ) thì lấy vòng cuối đã đọc bản này. */
function roundOf(view: ReviewView): number {
  const { session, turns } = view;
  const { round, versionId } = session.steps[session.step];
  const mine = turns.filter((t) => t.step === session.step && isReview(t));
  const read = mine.filter((t) => t.versionId === versionId).map((t) => t.round);
  const elsewhere = mine.some((t) => t.round === round && t.versionId !== versionId);
  return elsewhere && read.length ? Math.max(...read) : round;
}

const AGREED = "Đồng ý";
export interface Stance { role: Role; ai: ReviewAI; text: string; tone: "ok" | "warn" | "info" | "default" }

/** Từng AI đang nghĩ gì về bản đang xét, kể cả AI chưa có lượt nào. */
export function stances(view: ReviewView): Stance[] {
  const { session, turns } = view;
  const { seats, versionId } = session.steps[session.step];
  const round = roundOf(view);
  const current = currentVersion(view);
  const open = new Set(openFindings(view).map((f) => f.id));
  const last = (role: Role) => turns.filter((t) =>
    t.step === session.step && t.versionId === versionId && t.role === role && t.author === seats[role] && t.kind !== "ask" && (t.kind !== "compare" || isReview(t))).at(-1);

  const maker = (): Pick<Stance, "text" | "tone"> => {
    const turn = last("maker");
    if (turn?.status === "running") return { text: "Đang viết…", tone: "info" };
    if (turn && turn.status !== "done") return { text: "Chưa có kết quả", tone: "warn" };
    if (fixable(view).length) return { text: view.running ? "Chờ tới lượt sửa" : "Chờ bạn bấm “Sửa theo ý kiến”", tone: "warn" };
    if (!current) return { text: "Chưa viết", tone: "default" };
    return current.author === seats.maker ? { text: `Đã viết V${current.n}`, tone: "ok" } : { text: "Chưa có ý phải sửa", tone: "default" };
  };
  const reviewer = (role: Role): Pick<Stance, "text" | "tone"> => {
    const turn = last(role);
    if (!turn || turn.round !== round) return { text: "Chưa góp ý", tone: "default" };
    if (turn.status === "running") return { text: "Đang đọc…", tone: "info" };
    if (turn.status !== "done") return { text: "Chưa có kết quả", tone: "warn" };
    const left = turn.findings.filter((f) => open.has(f.id)).length;
    if (left) return { text: `Còn ${left} ý`, tone: "warn" };
    return turn.findings.some((f) => f.level !== "note") ? { text: "Bạn đã bác ý", tone: "default" } : { text: AGREED, tone: "ok" };
  };
  return (["maker", "audience", "critic"] as const).map((role) => ({ role, ai: seats[role], ...(role === "maker" ? maker() : reviewer(role)) }));
}

export function verdict(view: ReviewView): { title: string; detail: string } {
  const { session } = view;
  if (session.status === "cancelled") return { title: "Phiên đã hủy", detail: "Ý tưởng đã trở lại lịch tự động." };
  if (session.status === "done") {
    return session.postId
      ? { title: "Đã chốt, bài nằm ở Chờ duyệt", detail: "Bạn vẫn là người duyệt và đăng." }
      : { title: "Đã chốt nhưng chưa tạo được bài", detail: "Bấm “Mở lại nội dung” rồi chốt lại." };
  }
  if (view.running) return { title: "Hội đồng đang làm", detail: "Bạn vẫn nhắn được trong lúc chờ." };
  if (!session.steps[session.step].versionId) return { title: "Chưa có góp ý vì chưa có bản viết", detail: "Chạy vòng góp ý để Chuyên viên nội dung viết V1." };
  const reviews = turnsOnCurrent(view).filter(isReview);
  if (!reviews.length) {
    return { title: "Chưa có góp ý cho bản này", detail: "Chạy vòng góp ý, hoặc chốt luôn nếu bạn đã ưng." };
  }
  const fresh = reviews.some((t) => t.status === "done" && t.round === roundOf(view));
  const open = openFindings(view);
  const count = (level: Finding["level"]) => open.filter((f) => f.level === level).length;
  const parts = [[count("block"), "ý chặn"], [count("fix"), "ý nên sửa"], [count("note"), "ghi chú bạn đã nhận"]] as const;
  const title = parts.filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(", ");
  if (title) {
    return { title, detail: fresh ? "Sửa theo ý kiến, phán từng ý, hoặc chốt nếu bạn chấp nhận." : "Đây là ý của vòng trước: vòng vừa rồi không có kết quả dùng được." };
  }
  if (stances(view).filter((s) => s.text === AGREED).length === 2) {
    return { title: "Hội đồng đồng thuận", detail: "Hai bên góp ý đều đồng ý với bản này. Bạn có thể chốt bước này." };
  }
  return fresh
    ? { title: "Không còn ý chặn hay nên sửa", detail: "Bạn có thể chốt bước này." }
    : { title: "Vòng vừa rồi không có kết quả dùng được", detail: "Lượt lỗi, bị dừng hoặc chỉ để tham khảo. Xem từng lượt rồi chạy lại." };
}

/** Trường `say` trong JSON AI trả về; "" nếu lượt cũ chưa có hoặc không đọc được. */
function sayOf(reply: string): string {
  try {
    const { say } = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)) as { say?: unknown };
    return typeof say === "string" ? say.trim() : "";
  } catch { return ""; }
}

/** Câu mở đầu tin nhắn của một AI trong khung chat. */
export function chatMessage(turn: ReviewTurn): string {
  if (turn.kind === "ask") return turn.reply;
  if (turn.kind === "compare") {
    const vote = turn.responses[0];
    return `Mình chọn ${vote?.decision === "accept" ? "bản mới" : "giữ bản cũ"}. ${vote?.reason ?? ""}`.trim();
  }
  if (turn.kind === "write") return "Mình viết xong bản đầu, mời cả nhóm xem.";
  const say = sayOf(turn.reply);
  if (say) return say;
  if (turn.kind === "revise") return "Mình đã xem từng góp ý và viết bản mới.";
  if (turn.kind === "upgrade") return "Mình thử viết một bản hay hơn.";
  return turn.findings.length ? `Mình có ${turn.findings.length} góp ý.` : "Mình đồng ý với bản này.";
}

export type ChatItem =
  | { type: "divider"; key: string; step: Step; round: number; at: string }
  | { type: "turn"; key: string; at: string; turn: ReviewTurn }
  | { type: "directive"; key: string; at: string; directive: Directive }
  | { type: "version"; key: string; at: string; version: ReviewVersion };

/** Mọi thứ trong phiên theo đúng thứ tự thời gian, đọc từ trên xuống. */
export function timeline({ session, turns, versions }: ReviewView): ChatItem[] {
  const items: ChatItem[] = [
    // Bản mới đứng trước lượt kiểm nó khi trùng mốc thời gian.
    ...versions.map((version) => ({ type: "version" as const, key: version.id, at: version.createdAt, version })),
    ...session.directives.map((directive) => ({ type: "directive" as const, key: directive.id, at: directive.at, directive })),
    ...turns.map((turn) => ({ type: "turn" as const, key: turn.id, at: turn.createdAt, turn })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  let last = "";
  return items.flatMap((item) => {
    if (item.type !== "turn" || !item.turn.round) return [item];
    const { step, round } = item.turn;
    if (`${step}:${round}` === last) return [item];
    last = `${step}:${round}`;
    return [{ type: "divider" as const, key: `divider-${item.key}`, step, round, at: item.at }, item];
  });
}

/** Tên gọi được trong ô nhắn. Gõ có dấu hay không đều nhận. */
const MENTIONS: Record<string, ReviewAI | "direct"> = { chatgpt: "chatgpt", gemini: "agy", claude: "claude", chidao: "direct" };
export const plainTag = (word: string) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

/** Không gắn tag = nhắn cả nhóm. `@tên` gọi riêng từng AI, `@chỉđạo` thành chỉ đạo (tag này được bỏ khỏi chữ). */
export function readMentions(text: string): { ais: ReviewAI[]; direct: boolean; text: string } {
  const ais = new Set<ReviewAI>();
  let direct = false;
  const rest = text.replace(/(^|\s)@([\p{L}\p{M}]+)/gu, (all, space: string, word: string) => {
    const to = MENTIONS[plainTag(word)];
    if (to === "direct") { direct = true; return space; }
    if (to) ais.add(to);
    return all;
  });
  return { ais: [...ais], direct, text: rest.trim() };
}

/** Chia chữ quanh câu trích để tô sáng; `null` khi không tìm thấy nguyên văn. */
export function splitQuote(text: string, quote: string): [string, string, string] | null {
  const at = quote ? text.indexOf(quote) : -1;
  return at < 0 ? null : [text.slice(0, at), quote, text.slice(at + quote.length)];
}
