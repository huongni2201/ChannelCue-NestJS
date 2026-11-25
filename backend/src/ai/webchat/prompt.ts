/** Lệnh gửi cho AI. Bản gốc nằm giữa <<< và >>>. */
export function buildPrompt(original: string): string {
  return [
    "Viết lại bài đăng Facebook dưới đây bằng tiếng Việt để nghe khác bản gốc nhưng giữ NGUYÊN ý.",
    "Giữ nguyên số điện thoại, đường link, giá tiền và emoji. Chỉ đổi câu chữ và cách mở đầu.",
    "Không thêm khuyến mãi hay thông tin mới. Không giải thích, không đánh số, không đặt trong dấu ngoặc kép.",
    "CHỈ trả đúng bản viết lại, không hỏi lại, không thêm hành động nào khác.",
    "",
    `<<<${original}>>>`,
  ].join("\n");
}

const digits = (s: string) => s.replace(/\D/g, "");
const links = (s: string) => (s.match(/https?:\/\/[^\s)]+/g) ?? []).map((u) => u.replace(/[.,;:!?]+$/, ""));
const numbers = (s: string) => (s.match(/\+?\d[\d .\-]{4,}\d/g) ?? []).map(digits).filter((d) => d.length >= 6);
// Giá có đơn vị: 500k, 2tr5, 350 nghìn, 1.500.000đ. Chữ cái liền sau thì không tính ("5 khách").
const prices = (s: string) =>
  (s.match(/\d+(?:[.,]\d+)*\s?(?:k|tr|triệu|nghìn|ngàn|đ|vnđ|vnd|₫)(?:\d+)?(?![\p{L}\d])/giu) ?? []).map((p) => p.toLowerCase().replace(/[\s.,]/g, ""));

/** Bản viết lại không rỗng và còn đủ mọi link, mọi dãy ≥6 chữ số (điện thoại) và mọi giá có đơn vị của bản gốc. */
export function keepsFacts(original: string, rewrite: string): boolean {
  if (!rewrite.trim()) return false;
  const d = digits(rewrite);
  const p = prices(rewrite);
  return links(original).every((u) => rewrite.includes(u)) && numbers(original).every((n) => d.includes(n)) && prices(original).every((x) => p.includes(x));
}

const LEAD_IN = /^\s*(đây là|dưới đây|sau đây|bản viết lại|here is|here's|sure|tất nhiên|được rồi|bạn muốn|bạn có muốn|mình có thể|tôi có thể)/i;

/** Lý do bản trả về không phải một bài viết lại dùng được ("" = dùng được): hỏi lại, lời dẫn, quá ngắn/dài, sót ký hiệu của lệnh. */
export function rewriteProblem(original: string, reply: string): string {
  const r = reply.trim();
  if (!r) return "AI trả về rỗng";
  if (r.includes("<<<") || r.includes(">>>")) return "AI chép lại ký hiệu của lệnh";
  if (LEAD_IN.test(r)) return "AI trả lời bằng lời dẫn/câu hỏi thay vì bài viết";
  if (/\?\s*$/.test(r) && !/\?\s*$/.test(original.trim())) return "AI hỏi lại thay vì viết lại";
  if (r.length < original.trim().length * 0.4) return "bản viết lại quá ngắn so với bản gốc";
  if (r.length > original.trim().length * 2.5 + 40) return "bản viết lại quá dài so với bản gốc";
  return "";
}
