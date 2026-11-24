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

/** Bản viết lại không rỗng và còn đủ mọi link, mọi dãy ≥6 chữ số (điện thoại, giá) của bản gốc. */
export function keepsFacts(original: string, rewrite: string): boolean {
  if (!rewrite.trim()) return false;
  const d = digits(rewrite);
  return links(original).every((u) => rewrite.includes(u)) && numbers(original).every((n) => d.includes(n));
}
