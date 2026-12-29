// Phần tính thuần của màn hội đồng. Chỉ `import type` để test chạy thẳng tệp nguồn.
import type { Finding, ReviewAI, ReviewVersion, ReviewView, Role, Step } from "@shared/content-review";

export function currentVersion(view: ReviewView, step: Step = view.session.step): ReviewVersion | undefined {
  return view.versions.find((v) => v.id === view.session.steps[step].versionId);
}

/** Ý góp cho bản đang xét: của vòng này, hoặc chủ kênh đã đồng ý. */
const turnsOnCurrent = ({ session, turns }: ReviewView) => turns.filter((t) =>
  t.step === session.step && t.versionId === session.steps[session.step].versionId && (t.status === "done" || t.status === "stale"));

const isReview = (t: ReviewView["turns"][number]) => t.kind === "review" || t.kind === "check";

export function openFindings(view: ReviewView): Finding[] {
  const { rulings } = view.session;
  const turns = turnsOnCurrent(view);
  // Mỗi ghế giữ ý ở lượt đọc được gần nhất của mình. Câu trích không khớp vẫn tính: chỉ không được tự sửa.
  const latest = new Map<Role | null, number>();
  for (const t of turns) if (t.status === "done" && isReview(t)) latest.set(t.role, Math.max(latest.get(t.role) ?? 0, t.round));
  return turns.flatMap((t) => t.findings.filter((f) => rulings[f.id] === "accept" || (
    t.status === "done" && t.round === latest.get(t.role) && rulings[f.id] !== "reject" && f.level !== "note")));
}

/** Ý máy chủ nhận để sửa: câu trích phải khớp, trừ khi chủ kênh đã đồng ý. */
export const fixable = (view: ReviewView) => openFindings(view).filter((f) => f.quoteOk || view.session.rulings[f.id] === "accept");

const AGREED = "Đồng ý";
export interface Stance { role: Role; ai: ReviewAI; text: string; tone: "ok" | "warn" | "info" | "default" }

/** Từng AI đang nghĩ gì về bản đang xét, kể cả AI chưa có lượt nào. */
export function stances(view: ReviewView): Stance[] {
  const { session, turns } = view;
  const { seats, round, versionId } = session.steps[session.step];
  const current = currentVersion(view);
  const open = new Set(openFindings(view).map((f) => f.id));
  const last = (role: Role) => turns.filter((t) =>
    t.step === session.step && t.versionId === versionId && t.role === role && t.author === seats[role] && t.kind !== "ask").at(-1);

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
  if (!session.steps[session.step].versionId) return { title: "Chưa có góp ý vì chưa có bản viết", detail: "Chạy vòng góp ý để Người làm viết V1." };
  const reviews = turnsOnCurrent(view).filter(isReview);
  if (!reviews.length) {
    return { title: "Chưa có góp ý cho bản này", detail: "Chạy vòng góp ý, hoặc chốt luôn nếu bạn đã ưng." };
  }
  const fresh = reviews.some((t) => t.status === "done" && t.round === session.steps[session.step].round);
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

/** Chia chữ quanh câu trích để tô sáng; `null` khi không tìm thấy nguyên văn. */
export function splitQuote(text: string, quote: string): [string, string, string] | null {
  const at = quote ? text.indexOf(quote) : -1;
  return at < 0 ? null : [text.slice(0, at), quote, text.slice(at + quote.length)];
}
