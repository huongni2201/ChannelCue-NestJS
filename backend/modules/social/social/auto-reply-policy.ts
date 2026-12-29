import { foldText } from "../../chat-hub/public-api.mjs";
import { unbackedFact } from "../ai/webchat/prompt.js";

/** Chế độ "AI tự chăm sóc" chỉ tự gửi câu có căn cứ; còn lại nằm ở Chờ duyệt kèm lý do. */

// So bản bỏ dấu và bắt theo từ gốc: chặn thừa chỉ tốn một lần duyệt, chặn sót là gửi sai cho khách.
const NEEDS_HUMAN = ["khiếu nại", "phàn nàn", "lỗi", "hỏng", "rách", "vỡ", "sai", "thiếu", "nhầm", "chưa nhận", "chưa giao", "chưa thấy", "hoàn tiền", "hoàn lại", "trả tiền", "trả lại", "trả hàng", "hủy", "lừa", "công an", "bực", "tức quá", "quá tệ", "bớt", "giảm", "mặc cả", "gặp quản lý"];
const GREETINGS = new Set(["chao", "hi", "hello", "alo"]);
const FILLERS = new Set(["xin", "shop", "ad", "admin", "em", "e", "anh", "a", "chi", "c", "ban", "oi", "nhe", "nha", "minh"]);
const MAX_AGE_MS = 24 * 3600_000;

interface AutoReplyItem {
  text?: string;
  platform?: string;
  sources?: string[];
  auto?: unknown;
  autoTaskAt?: string;
  createdAt?: string;
  at?: string;
  fromSelf?: boolean;
  threadType?: number;
  hubZalo?: boolean;
  backlog?: boolean;
  /** false = tài liệu tìm được chỉ khớp một từ. */
  grounded?: boolean;
  /** Câu AI viết, và dữ kiện có trong tài liệu + hồ sơ shop lúc viết. Thiếu `facts` thì coi như không có căn cứ. */
  suggestion?: string;
  facts?: string[];
}

interface AutoReplyContext {
  now: number;
  newerFromSameThread: boolean;
  /** null = Kênh Chat chưa sẵn sàng. */
  zaloHandledByChatHub: boolean | null;
  openComplaint?: boolean;
}

const words = (s: unknown) => foldText(String(s || "")).split(/[^a-z0-9]+/).filter(Boolean).join(" ");

export function needsHuman(message: unknown) {
  const text = ` ${words(message)} `;
  return NEEDS_HUMAN.some((phrase) => text.includes(` ${words(phrase)} `));
}

export function autoSendVerdict(item: AutoReplyItem, ctx: AutoReplyContext): { auto: boolean; reason: string } {
  const no = (reason: string) => ({ auto: false, reason });
  if (item.auto || item.autoTaskAt) return no("luật từ khóa đã xử lý");
  if (ctx.zaloHandledByChatHub === null) return no("Kênh Chat chưa sẵn sàng");
  if (item.fromSelf) return no("tin của chính shop");
  if (item.backlog) return no("tin có sẵn từ lần quét đầu");
  if (item.platform === "zalo" && (ctx.zaloHandledByChatHub || item.hubZalo)) return no("Zalo đang do Kênh Chat trả lời");
  if (item.platform === "zalo" && item.threadType === 1) return no("tin trong nhóm");
  if (ctx.newerFromSameThread) return no("khách đã nhắn tin mới hơn");
  if (!(ctx.now - Date.parse(item.createdAt || item.at || "") <= MAX_AGE_MS)) return no("tin đã quá 24 giờ");
  const text = words(item.text);
  if (needsHuman(item.text)) return no("khiếu nại hoặc mặc cả");
  if (ctx.openComplaint) return no("khách còn khiếu nại chưa xử lý");
  const suggestion = String(item.suggestion || "");
  if (suggestion.includes("<<<") || suggestion.includes(">>>")) return no("câu trả lời lẫn ký hiệu của lệnh");
  const unbacked = unbackedFact(suggestion, item.facts ?? []);
  if (unbacked) return no(`câu trả lời có "${unbacked}" không thấy trong tài liệu`);
  const list = text.split(" ");
  if (list.some((w) => GREETINGS.has(w)) && list.every((w) => GREETINGS.has(w) || FILLERS.has(w))) return { auto: true, reason: "" };
  if (!item.sources?.length) return no("chưa có trong tài liệu");
  if (item.grounded === false) return no("tài liệu chỉ khớp một phần");
  return { auto: true, reason: "" };
}
