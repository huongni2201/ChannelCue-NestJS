// Cách khách hay nói khác chữ trong tài liệu. Cách gọi riêng của từng shop thì dùng "hỏi nhanh".
import { foldText } from "../lib/text.mjs";

const GROUPS = [
  ["ship", "giao hàng", "vận chuyển", "nhận hàng"],
  ["freeship", "miễn phí vận chuyển"],
  ["bao lâu", "mấy hôm", "mấy ngày", "thời gian"],
  ["địa chỉ", "chỗ nào", "ở đâu", "nằm đâu"],
  ["mở cửa", "đóng cửa", "mấy giờ"],
  ["ck", "chuyển khoản"],
  ["cod", "thanh toán khi nhận hàng"],
  ["size", "cỡ", "kích cỡ"],
  ["vải", "chất liệu"],
  ["sỉ", "mua buôn", "lấy nhiều", "chiết khấu"],
  ["đổi trả", "trả lại", "không vừa"],
];
// Bỏ dấu thì trùng từ rất thường gặp (cỡ/có, vải/vai, sỉ/si) → chỉ nhận khi khách gõ có dấu.
const NEEDS_DIACRITICS = new Set(["cỡ", "sỉ", "vải"]);

const words = (s: string) => ` ${s.toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;

export function expandSynonyms(question: string): string[] {
  const asTyped = words(question);
  const unaccented = foldText(asTyped) === asTyped;
  const has = (phrase: string) => unaccented
    ? !NEEDS_DIACRITICS.has(phrase) && asTyped.includes(` ${foldText(phrase)} `)
    : asTyped.includes(` ${phrase} `);
  return GROUPS.filter((group) => group.some(has)).flat();
}
