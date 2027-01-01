import { stripDiacritics } from "../lib/text.mjs";
import { pageFieldId } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";
// Nhờ model ghi thêm điều mới biết về khách: dòng [[NHO: Khoá=giá trị; ...]] — tách ra, không gửi khách.
const MEMORY_NOTE = /\[\[NHO:([\s\S]*?)\]\]/;

export const DEFAULT_HOLD_REPLY = "Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ.";
// Không báo được cho ai thì không hứa "báo ngay": xin cách liên hệ (trong nhóm thì không xin số giữa đám đông).
export const NO_OWNER_HOLD_REPLY = "Dạ câu này em chưa có thông tin chính xác. Anh/chị cho em xin tên và số điện thoại để bên em liên hệ lại ạ.";
export const GROUP_HOLD_REPLY = "Dạ câu này em chưa có thông tin chính xác, anh/chị nhắn riêng cho shop giúp em ạ.";
export const DEFAULT_PERSONA = "Bạn là nhân viên tư vấn của cửa hàng. Xưng 'em', gọi khách là 'anh/chị'.";

export function findQuickAnswer(quickReplies: {when: string; reply: string}[], text: string) {
  const normalized = stripDiacritics(text.toLowerCase()).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  for (const quick of quickReplies || []) {
    const keywords = String(quick.when || "").split("|").map((x) => stripDiacritics(x.toLowerCase()).trim()).filter(Boolean);
    if (keywords.some((t) => ` ${normalized} `.includes(` ${t} `))) return quick.reply;   // nguyên từ: "hi" không khớp "ship"
  }
  return null;
}

// Tự ghi SĐT, email, tên tự xưng, địa chỉ khi khách nhắn. Khoá là khoá dữ liệu (tiếng Việt) lưu trong customer_memory.
export function extractCustomerFacts(text: string) {
  const facts: Record<string, string> = {};
  const phone = /(?:\+?84|0)(?:[\s.-]?\d){9}\b/.exec(text); if (phone) facts["SĐT"] = phone[0].replace(/[\s.-]/g, "");
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text); if (email) facts["Email"] = email[0];
  const name = /(?:tên (?:em|anh|chị|mình|tôi) là|(?:em|anh|chị|mình|tôi) tên(?: là)?)\s+([\p{L} ]{2,30}?)(?=[,.!?\n]|$)/iu.exec(text);
  if (name) facts["Tên"] = name[1].trim();
  const addressMatch = /(?:địa chỉ(?: (?:em|anh|chị|mình|của \S+))?(?: là)?|giao (?:về|tới|đến|cho \S+ ở)|ship (?:về|tới|đến)|nhà (?:em|anh|chị|mình) ở)[:\s]+([^\n]{6,160})/i.exec(text);
  if (addressMatch) {
    const address = addressMatch[1].replace(/[\s,.!]*(?:nhé|nha|nhá|ạ|nhe|đó|nhen|với|giúp (?:em|mình)|luôn)?[\s.!?]*$/iu, "").trim();
    // Chỉ nhận khi giống địa chỉ thật (có số nhà hoặc đơn vị hành chính) và không phải câu hỏi
    // ("giao về đâu em nhớ không") — nếu không sẽ ghi đè địa chỉ đúng đã lưu.
    const isQuestion = /\?|(?<!\p{L})(?:đâu|gì|nào|không|khong|ko|chưa|nhớ|mấy|vậy|hả|bao (?:nhiêu|nhieu|lâu|lau)|may ngay)(?!\p{L})/iu.test(addressMatch[1]);
    const looksLikeAddress = /\d|(?<!\p{L})(?:đường|phố|phường|xã|quận|huyện|tp|thành phố|tỉnh|thôn|ấp|ngõ|hẻm|kiệt)(?!\p{L})/iu.test(address);
    if (address.length >= 6 && !isQuestion && looksLikeAddress) facts["Địa chỉ"] = address;
  }
  return facts;
}

// Tách dòng [[NHO: Khoá=giá trị; ...]] khỏi câu trả lời: { text (đã bỏ dòng ghi nhớ), facts }.
export function splitMemoryNote(answer: string) {
  const note = MEMORY_NOTE.exec(answer);
  const text = answer.replace(/\[\[NHO:[\s\S]*?(?:\]\]|$)/g, "").trim();
  const facts: Record<string, string> = {};
  if (note) {
    for (const pair of note[1].split(";")) {
      const [rawKey, ...rawValue] = pair.split("="); const factKey = rawKey?.trim(), factValue = rawValue.join("=").trim();
      if (factKey && factValue && factKey.length <= 30 && !/^(?:không|chưa|n\/a|null|-)$/i.test(factValue)) facts[factKey] = factValue;
    }
  }
  return { text, facts };
}

/** Chuẩn hoá "8:00 – 22:00" thành "08:00-22:00". Trống trả ""; không đọc được trả null. */
export function normalizeHours(hours: unknown): string | null {
  const raw = String(hours || "").trim();
  if (!raw) return "";
  const m = /^(\d{1,2})[:h](\d\d)\s*[-–—]\s*(\d{1,2})[:h](\d\d)$/i.exec(raw);
  if (!m || +m[1] > 24 || +m[3] > 24 || +m[2] > 59 || +m[4] > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}-${m[3].padStart(2, "0")}:${m[4]}`;
}

// "08:00-22:00" theo giờ Việt Nam; trống = cả ngày.
export function isWithinHours(hours: string) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(normalizeHours(hours) || "");
  if (!m) return true;
  const vnNow = new Date(Date.now() + 7 * 3600e3);
  const minutes = vnNow.getUTCHours() * 60 + vnNow.getUTCMinutes();
  const start = +m[1] * 60 + +m[2], end = +m[3] * 60 + +m[4];
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

// Câu ngắn hoặc chỉ trỏ ("cái này", "mẫu đó", "còn ko") — nghĩa nằm ở tin trước.
export function isTruncatedAnswer(text: string) {
  const t = String(text || "").trim();
  return t.length < 18 || /(?<!\p{L})(?:cái (?:này|đó|kia)|mẫu (?:này|đó|kia)|nó|loại (?:này|đó)|sp này)(?!\p{L})/iu.test(t);
}

// Một số model ghi lời tự nghĩ vào câu trả lời ("Người dùng hỏi phí ship - tôi sẽ trả lời ngắn gọn",
// "I'll keep it brief"). Bỏ các đoạn đầu kiểu đó, không bao giờ gửi cho khách.
export function stripThinking(text: string) {
  let s = String(text || "").replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
  const THINKING_PREFIX = /^(?:(?:người dùng|khách(?: hàng)?|user|the user)\s+(?:hỏi|muốn|đang|vừa|is|wants|asked|asks)|(?:tôi|mình|em) (?:sẽ|cần|nên) (?:trả lời|viết|giữ|kiểm tra)|i(?:'ll| will| should| need to| must)\b|let me\b|okay[,.]|ok[,.] |so the user\b|i'm going to\b)/iu;
  for (let i = 0; i < 3; i++) {
    const [head, ...rest] = s.split(/\n+/);
    if (!rest.length || !THINKING_PREFIX.test(head.trim())) break;
    s = rest.join("\n").trim();
  }
  // Câu tự nghĩ dính liền đầu đoạn: "I'll keep it brief. Dạ, ..." → cắt tới câu đầu tiên.
  s = s.replace(/^(?:(?:[Nn]gười dùng|[Tt]he user|[Uu]ser)[^.\n]{0,160}?[.\n]\s*|[Ii](?:'ll| will| should)[^.\n]{0,120}[.]\s*)+(?=\p{Lu})/u, "");
  // Zalo/FB hiện chữ thường: bỏ dấu markdown model hay chèn (**đậm**, # tiêu đề, `mã`).
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/`([^`]+)`/g, "$1");
  return s.trim();
}

/** Bot chỉ phục vụ Page của lĩnh vực mặc định. Khoá cuộc Fanpage: "fb:<pageId>:<psid>". */
export const otherFieldPage = (key: string) => key.startsWith("fb:") && pageFieldId(key.split(":")[1]) !== DEFAULT_FIELD_ID;

/** Cuộc nằm trong danh sách bỏ qua, hoặc đã giao nhân viên khi bật "Bot im". Dùng chung cho trả lời và nhắc tự động. */
export function silencedByConfig(config: Record<string, any> | undefined, key: string, assignee?: unknown) {
  return (config?.ignoreList || []).includes(key) || Boolean(config?.botSilentWhenAssigned && assignee);
}
