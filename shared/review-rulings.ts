// Luật bác ý của hội đồng, dùng chung máy chủ và giao diện. Chỉ `import type` để test giao diện chạy thẳng tệp nguồn.
import type { Finding, ReviewTurn, Verdict } from "./content-review.js";

/** So chữ mà không vướng khác biệt khoảng trắng và cách ghép dấu. */
export const squash = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();

/** Ghế này nêu lại câu mà chủ kênh đã bác ở lượt trước của chính ghế đó. Ý của ghế khác về cùng câu không bị ảnh hưởng. */
export function raisedAgain(rulings: Record<string, Verdict>, turns: ReviewTurn[], turn: ReviewTurn, finding: Finding): boolean {
  const quote = squash(finding.quote);
  return !!quote && turns.slice(0, turns.indexOf(turn)).some((t) => t.role === turn.role
    && t.findings.some((f) => rulings[f.id] === "reject" && squash(f.quote) === quote));
}

/** Lượt đã đọc và xét một bản. Chấm mù chỉ tính cho bản mà người chấm đã chọn. */
export const isReview = (turn: ReviewTurn) => turn.kind === "review" || turn.kind === "check"
  || (turn.kind === "compare" && turn.responses[0]?.decision === "accept");
