// Bỏ dấu để "giá" khớp "gia" — khách nhắn không dấu rất nhiều. Giữ nguyên chữ hoa/thường.
export function stripDiacritics(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

// Bỏ dấu và hạ chữ thường: dùng để so từ khoá không phân biệt dấu/hoa thường.
/** Số trong bảng: "250.000", "250,000", "1,250,000 đ", "250k", "1,2tr", "12,5". Không đọc được thì null, đừng đoán. */
export function parseAmount(raw: unknown): number | null {
  const s = String(raw ?? "").toLowerCase().replace(/\s/g, "").replace(/^₫/, "")
    .replace(/\/\p{L}+$/u, "").replace(/(?<=\d|k|tr)(vnđ|vnd|đồng|đ|₫|cái|chiếc|hộp|bộ|kg)$/u, "");
  const m = /^(-?)([\d.,]+)(k|tr|triệu|nghìn|ngàn)?$/.exec(s);
  if (!m) return null;
  const [, sign, digits, unit] = m;
  let plain: string;
  if (/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(digits)) plain = digits.replace(/[.,]/g, "");                          // ngăn nghìn
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(digits)) plain = digits.replace(/\./g, "").replace(",", ".");                // 1.250,50
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(digits)) plain = digits.replace(/,/g, "");                                   // 1,250.50
  else if (/^\d+([.,]\d+)?$/.test(digits)) plain = digits.replace(",", ".");                                             // 12,5
  else return null;
  const scale = !unit ? 1 : unit.startsWith("tr") ? 1_000_000 : 1000;
  return (sign ? -1 : 1) * (unit ? Math.round(Number(plain) * scale) : Number(plain));
}

export const foldText = (s: string) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
