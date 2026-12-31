// Đọc số tiền trong chữ tiếng Việt, dùng chung cho soát bài viết, tin nhắn và lọc tour.

const UNITS: Record<string, number> = { k: 1e3, "nghìn": 1e3, "ngàn": 1e3, tr: 1e6, "triệu": 1e6 };
export const MONEY = /(\d+(?:[.,]\d+)*)(?:\s?(k|tr|triệu|nghìn|ngàn|đồng|đ|vnđ|vnd|₫)(\d{1,3})?(?![\p{L}\d]))?/giu;
const THOUSANDS = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/;

/** 35k = 35.000đ = 35000. 0 = không phải số tiền. */
export function moneyValue(digits: string, unit = "", rest = ""): number {
  const whole = THOUSANDS.test(digits) || !unit ? Number(digits.replace(/[.,]/g, "")) : Number(digits.replace(",", "."));
  if (!unit) return THOUSANDS.test(digits) || /^[1-9]\d{4,7}$/.test(digits) ? whole : 0;
  return Math.round((whole + (rest ? Number(`0.${rest}`) : 0)) * (UNITS[unit.toLowerCase()] ?? 1)) || 0;
}

/** Mọi số tiền theo thứ tự trong câu; `before`/`after` là chữ hai bên. */
export const moneyIn = (text: string): { value: number; before: string; after: string }[] => {
  const s = String(text).normalize("NFC");
  return [...s.matchAll(MONEY)].map((m) => ({ value: moneyValue(m[1], m[2], m[3]), before: s.slice(0, m.index), after: s.slice(m.index + m[0].length) })).filter((m) => m.value);
};
