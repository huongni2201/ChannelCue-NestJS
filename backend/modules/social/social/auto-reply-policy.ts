import { foldText } from "../../chat-hub/lib/text.mjs";

/** Chế độ "AI tự chăm sóc" chỉ tự gửi câu có căn cứ; còn lại nằm ở Chờ duyệt kèm lý do. */

const NEEDS_HUMAN = ["khiếu nại", "hoàn tiền", "trả hàng", "hàng lỗi", "bị hỏng", "lừa đảo", "hủy đơn", "công an", "bớt", "giảm thêm", "gặp quản lý"];
const GREETING = /^(chao|hi|hello|alo)( |$)/;
const GREETING_MAX_WORDS = 5;
const MAX_AGE_MS = 24 * 3600_000;

export interface AutoReplyItem {
  text?: string;
  platform?: string;
  sources?: string[];
  auto?: unknown;
  autoTaskAt?: string;
  createdAt?: string;
  at?: string;
}

export interface AutoReplyContext {
  now: number;
  newerFromSameThread: boolean;
  zaloHandledByChatHub: boolean;
}

const words = (s: unknown) => foldText(String(s || "")).split(/[^a-z0-9]+/).filter(Boolean).join(" ");

export function autoSendVerdict(item: AutoReplyItem, ctx: AutoReplyContext): { auto: boolean; reason: string } {
  const no = (reason: string) => ({ auto: false, reason });
  if (item.auto || item.autoTaskAt) return no("luật từ khóa đã xử lý");
  if (item.platform === "zalo" && ctx.zaloHandledByChatHub) return no("Zalo đang do Kênh Chat trả lời");
  if (ctx.newerFromSameThread) return no("khách đã nhắn tin mới hơn");
  if (!(ctx.now - Date.parse(item.createdAt || item.at || "") <= MAX_AGE_MS)) return no("tin đã quá 24 giờ");
  const text = words(item.text);
  if (NEEDS_HUMAN.some((phrase) => ` ${text} `.includes(` ${words(phrase)} `))) return no("khiếu nại hoặc mặc cả");
  if (GREETING.test(text) && text.split(" ").length <= GREETING_MAX_WORDS) return { auto: true, reason: "" };
  if (!item.sources?.length) return no("chưa có trong tài liệu");
  return { auto: true, reason: "" };
}
