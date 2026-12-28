// Phần tính thuần của màn hội đồng. Chỉ `import type` để test chạy thẳng tệp nguồn.
import type { Finding, ReviewVersion, ReviewView, Step } from "@shared/content-review";

export function currentVersion(view: ReviewView, step: Step = view.session.step): ReviewVersion | undefined {
  return view.versions.find((v) => v.id === view.session.steps[step].versionId);
}

/** Ý góp cho bản đang xét: của vòng này, hoặc chủ kênh đã đồng ý. */
const turnsOnCurrent = ({ session, turns }: ReviewView) => turns.filter((t) =>
  t.step === session.step && t.versionId === session.steps[session.step].versionId && (t.status === "done" || t.status === "stale"));

export function openFindings(view: ReviewView): Finding[] {
  const { rulings } = view.session;
  const { round } = view.session.steps[view.session.step];
  return turnsOnCurrent(view).flatMap((t) => t.findings.filter((f) => rulings[f.id] === "accept" || (
    t.status === "done" && t.round === round && rulings[f.id] !== "reject" && f.quoteOk && f.level !== "note")));
}

export function verdict(view: ReviewView): { title: string; detail: string } {
  const { session } = view;
  if (session.status === "cancelled") return { title: "Phiên đã hủy", detail: "Ý tưởng đã trở lại lịch tự động." };
  if (session.status === "done") return { title: "Đã chốt, bài nằm ở Chờ duyệt", detail: "Bạn vẫn là người duyệt và đăng." };
  if (view.running) return { title: "Hội đồng đang làm", detail: "Bạn vẫn nhắn được trong lúc chờ." };
  if (!session.steps[session.step].versionId) return { title: "Chưa có góp ý vì chưa có bản viết", detail: "Chạy vòng góp ý để Người làm viết V1." };
  if (!turnsOnCurrent(view).some((t) => t.kind === "review" || t.kind === "check")) {
    return { title: "Chưa có góp ý cho bản này", detail: "Chạy vòng góp ý, hoặc chốt luôn nếu bạn đã ưng." };
  }
  const open = openFindings(view);
  const count = (level: Finding["level"]) => open.filter((f) => f.level === level).length;
  const parts = [[count("block"), "ý chặn"], [count("fix"), "ý nên sửa"], [count("note"), "ghi chú bạn đã nhận"]] as const;
  const title = parts.filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(", ");
  return title
    ? { title, detail: "Sửa theo ý kiến, phán từng ý, hoặc chốt nếu bạn chấp nhận." }
    : { title: "Không còn ý chặn hay nên sửa", detail: "Bạn có thể chốt bước này." };
}

/** Chia chữ quanh câu trích để tô sáng; `null` khi không tìm thấy nguyên văn. */
export function splitQuote(text: string, quote: string): [string, string, string] | null {
  const at = quote ? text.indexOf(quote) : -1;
  return at < 0 ? null : [text.slice(0, at), quote, text.slice(at + quote.length)];
}
