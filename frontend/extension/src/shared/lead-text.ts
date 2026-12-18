/** Bóc SĐT Việt Nam và chấm ý định mua/bán từ văn bản; dùng chung cho scan (DOM) và fb-parse (GraphQL). */

/** SĐT Việt Nam: 03/05/07/08/09 + 8 số, hoặc +84/84 + 9 số. */
const VN_PHONE = /(?:\+84|84|0)(?:3|5|7|8|9)\d{8}\b/g;
/** SĐT viết cách quãng: "0987 654 321", "0987.654.321". */
const VN_PHONE_LOOSE = /0(?:3|5|7|8|9)(?:[\s.\-]?\d){8}/g;

export function allPhones(text: unknown): string[] {
  const out = new Set<string>();
  for (const raw of String(text || "").match(VN_PHONE) || []) {
    let d = raw.replace(/\D/g, "");
    if (d.startsWith("84") && d.length === 11) d = "0" + d.slice(2);
    if (/^0[35789]\d{8}$/.test(d)) out.add(d);
  }
  for (const raw of String(text || "").match(VN_PHONE_LOOSE) || []) {
    const d = raw.replace(/\D/g, "");
    if (/^0[35789]\d{8}$/.test(d)) out.add(d);
  }
  return [...out];
}

const BUY_WORDS = [
  "cần mua", "muốn mua", "tìm mua", "cần tìm", "ai bán", "cho hỏi", "hỏi giá",
  "báo giá", "giá bao nhiêu", "cần thuê", "tìm chỗ", "đặt hàng", "cần đặt",
  "xin giá", "ib giá", "inbox giá", "cần liên hệ", "tư vấn giúp", "cần mua gấp",
];
const SELL_WORDS = [
  "chuyên bán", "bán buôn", "bán sỉ", "cửa hàng", "shop mình", "bên mình nhận",
  "nhận order", "đại lý", "phân phối", "tuyển đại lý", "giá sỉ", "combo giá",
];

export function intentScore(text: string) {
  const t = String(text || "").toLowerCase();
  let buy = 0;
  let sell = 0;
  for (const w of BUY_WORDS) if (t.includes(w)) buy += 1;
  for (const w of SELL_WORDS) if (t.includes(w)) sell += 1;
  return { buy, sell, kind: buy > sell ? "buyer" : sell > buy ? "seller" : "unknown" };
}
