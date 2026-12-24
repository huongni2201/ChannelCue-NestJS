// Bỏ dấu để "giá" khớp "gia" — khách nhắn không dấu rất nhiều. Giữ nguyên chữ hoa/thường.
export function stripDiacritics(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

// Bỏ dấu và hạ chữ thường: dùng để so từ khoá không phân biệt dấu/hoa thường.
export const foldText = (s: string) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
