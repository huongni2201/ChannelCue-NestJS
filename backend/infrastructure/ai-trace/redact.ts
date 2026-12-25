// Làm sạch dữ liệu trước khi ghi đĩa. Thuần: không đọc DB, không sửa đầu vào, luôn trả bản sao.
// shortcut: nhận tên và địa chỉ trong văn bản tự do bằng trường có tên và từ khoá; muốn bắt mọi tên riêng cần NER.
import { foldVi } from '../util.js';

export const MASK = '[đã ẩn]';

const SECRET_KEY = /cookie|passw(or)?d|mat_?khau|secret|api[_-]?key|authorization|credential|private[_-]?key|(access|refresh|bot|page|auth|session|id|user|verify)[_-]?token(?!s|_?count)|^token$|^(xs|c_user|datr|fr|sb|otp|pin)$/i;
// So sau khi bỏ dấu và đổi khoảng trắng thành "_": "Địa chỉ" → dia_chi, "SĐT" → sdt.
const PII_KEY = /^(ten_?nguoi|ten_?khach(_?hang)?|customer_?name|sender_?name|display_?name|full_?name|ho_?(va_?)?ten|contact_?name|recipient_?name|ten_?nguoi_?nhan|dia_?chi|address|shipping_?address|customer_?address|phone(_?number)?|sdt|so_?dien_?thoai|dien_?thoai|mobile|email|stk|so_?tai_?khoan|account_?number|card_?number|cccd|cmnd)$/;
const PII_BOX = /^(ghi_?nho|customer_?memory|customer_?profile|customer_?info|khach_?hang)$/;

const keyName = (key: string) => foldVi(key).trim().replace(/[\s-]+/g, '_');
export const isSecretKey = (key: string) => SECRET_KEY.test(keyName(key));
const isPiiKey = (key: string) => PII_KEY.test(keyName(key));
const isPiiBox = (key: string) => PII_BOX.test(keyName(key));

export function describeDataUri(value: string): string {
  const comma = value.indexOf(',');
  const type = /^data:([\w.+/-]*)/.exec(value)?.[1] || 'unknown';
  return `[data URI ${type}, ${Math.floor((value.length - comma - 1) * 3 / 4)} bytes]`;
}

const START = '(?<![\\p{L}\\p{N}_])';
const re = (source: string, flags = 'giu') => new RegExp(source, flags);

const ADMIN_WORD = /(phường|xã|quận|huyện|thị xã|thị trấn|tỉnh|thành phố|tp\.?|đường|phố|ngõ|ngách|hẻm|thôn|ấp|phuong|quan |huyen|duong|ngo )/i;
const ADDRESS_LEAD = re(`(${START}(?:địa chỉ|dia chi|đ/c|ship về|ship ve|giao (?:đến|tới|về)|gửi về|nhận hàng tại)(?:\\s+(?:của\\s+)?(?:em|mình|anh|chị|tôi|khách|nhận hàng))?(?:\\s*(?:là|:|=))?\\s*)([^\\n;"]{3,160})`);
const ADDRESS_PARTS = [
  re(`${START}(?:số\\s+)?\\d{1,5}(?:/\\d{1,5})*[a-z]?\\s+(?:đường|phố|ngõ|ngách|hẻm)\\s+[^,.\\n;"]+(?:,\\s*(?:phường|xã|quận|huyện|thị xã|thành phố|tp\\.?|tỉnh|p\\.|q\\.)[^,.\\n;"]*)*`),
  re(`${START}(?:ngõ|ngách|hẻm|số nhà)\\s+\\d+[^.\\n;"]*`),
  re(`${START}(?:phường|xã)\\s+[^,.\\n;"]{1,30},\\s*(?:quận|huyện|thị xã|thành phố|tp\\.?)\\s+[^,.\\n;"]{1,30}`),
];

// Mọi mẫu dài không giới hạn đều neo đầu bằng lookbehind để không quét bậc hai trên chuỗi lớn.
const PATTERNS: [RegExp, string | ((...groups: string[]) => string)][] = [
  [/data:[\w.+/-]*;base64,[A-Za-z0-9+/]+={0,2}/g, (match) => describeDataUri(match)],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, `Bearer ${MASK}`],
  [/(?<![\w-])eyJ[\w-]+\.[\w-]+\.[\w-]+/g, MASK],
  [/(?<![\w-])(?:sk|pk|rk)-[\w-]{8,}/g, MASK],
  [/(?<![\w-])AIza[\w-]{30,}/g, MASK],
  [/(?<![\w-])EAA[A-Za-z0-9]{20,}/g, MASK],
  [/(?<!\d)\d{6,12}:[A-Za-z0-9_-]{30,}/g, MASK],
  [/(?<![\w-])(cookie|set-cookie)(\s*:\s*)[^\n"]+/gi, `$1$2${MASK}`],
  [/(?<![\w-])(c_user|xs|datr|fr|sb|sessionid|session_id|sid|zpsid|zpw_sek)=[^;\s&"']+/gi, `$1=${MASK}`],
  [/([?&](?:access_token|refresh_token|token|api_key|apikey|key|secret|password|auth|sig|signature|code)=)[^&#\s"']+/gi, `$1${MASK}`],
  [/(?<=:\/\/)[^\s/@:"']{1,200}:[^\s/@"']{1,200}@/g, `${MASK}@`],
  [re(`(${START}(?:password|passwd|pwd|mật khẩu|mat khau|api[ _-]?key|apikey|client[ _-]?secret|secret|access[ _-]?token|refresh[ _-]?token|authorization|otp|mã otp)\\s*(?:là|is|:|=)\\s*)(?!\\[đã ẩn\\])[^\\s,;"'}]+`), `$1${MASK}`],
  // Token mờ dài: phải có cả chữ lẫn số và một khúc liền ≥16 ký tự (tránh che slug, mã sản phẩm ghép gạch nối).
  [/(?<![\w-])[\w-]{32,}(?![\w-])/g, (token) => /\d/.test(token) && /[A-Za-z]/.test(token) && (/[^-_]{16}/.test(token) || /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) ? MASK : token],
  [/(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '[email]'],
  [re(`${START}(?:\\+84[ .-]?|84|0)(?:[35789](?:[ .-]?\\d){8}|2(?:[ .-]?\\d){9})(?!\\p{N})`), '[SĐT]'],
  [re(`(${START}(?:stk|số tk|số tài khoản|so tai khoan|tài khoản|account(?: number)?|số thẻ|cccd|cmnd|căn cước)(?:\\s+[\\p{L}]+){0,2}?\\s*(?:là|:|=)?\\s*)\\d(?:[ .-]?\\d){5,19}`), '$1[số TK]'],
  [/(?<![\d.,])\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}(?!\d)/g, '[số thẻ]'],
  [/(?<![\d.,])\d{15,19}(?!\d)/g, (digits) => luhn(digits) ? '[số thẻ]' : digits],
  [re(`(${START}(?:tên (?:khách(?: hàng)?|người (?:nhận|gửi|mua))|họ (?:và )?tên|người nhận)\\s*[:=]\\s*)(?!\\[đã ẩn\\])[^\\n,;.|"]+`), `$1${MASK}`],
];

function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

function redactPatterns(input: string): string {
  if (input.length > 256 && /^[A-Za-z0-9+/]+={0,2}$/.test(input) && /\d/.test(input)) return `[base64 ${Math.floor(input.length * 3 / 4)} bytes]`;
  let out = input.normalize('NFC');
  // JSON lồng trong chuỗi: che theo tên trường.
  out = out.replace(/"([^"\\\n]{1,40})"(\s*:\s*)"((?:[^"\\\n]|\\.)*)"/g, (match, key: string, colon: string) => isSecretKey(key) || isPiiKey(key) ? `"${key}"${colon}"${MASK}"` : match);
  for (const [pattern, replacement] of PATTERNS) {
    out = typeof replacement === 'string' ? out.replace(pattern, replacement) : out.replace(pattern, replacement);
  }
  out = out.replace(ADDRESS_LEAD, (match, lead: string, rest: string) => /\d/.test(rest) || ADMIN_WORD.test(rest) ? `${lead}[địa chỉ]` : match);
  for (const pattern of ADDRESS_PARTS) out = out.replace(pattern, '[địa chỉ]');
  return out;
}

/** Thông tin khách dạng JSON hoặc các dòng "nhãn: giá trị" → giữ nhãn, che giá trị; không nhận dạng được thì che cả. */
export function maskPersonal(content: string): string {
  if (!content.trim()) return content;
  try {
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === 'object') return JSON.stringify(maskLeaves(parsed));
  } catch { /* không phải JSON */ }
  return content.split('\n').map((line) => {
    if (!line.trim() || line.trim().endsWith(':')) return line;
    const label = /^([^:\n]{1,40}:)\s*\S/.exec(line)?.[1];
    return label ? `${redactPatterns(label)} ${MASK}` : MASK;
  }).join('\n');
}

export function maskLeaves(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return value;
  if (Array.isArray(value)) return value.map(maskLeaves);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [redactPatterns(k), maskLeaves(v)]));
  return MASK;
}

/** Gom tên/địa chỉ/SĐT xuất hiện ở trường có tên để che cả khi chúng nằm trong văn bản tự do. */
function collect(value: unknown, found: Set<string>, mode: 'none' | 'field' | 'box', depth = 0) {
  if (depth > 20 || value === null || value === undefined) return;
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim().normalize('NFC');
    const min = mode === 'field' ? 2 : 6;
    if (mode !== 'none' && text.length >= min && text.length <= 120 && text !== MASK) found.add(text);
    return;
  }
  if (typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    const next = Array.isArray(value) ? mode : isPiiKey(key) ? 'field' : isPiiBox(key) || mode === 'box' ? 'box' : 'none';
    collect(child, found, next, depth + 1);
  }
}

export interface Redactor {
  text(value: string): string;
  value(value: unknown): unknown;
}

/** `sources`: mọi dữ liệu của trace (quét trước để biết tên khách); `names`: giá trị cá nhân biết thêm. */
export function createRedactor(sources: unknown[] = [], names: string[] = []): Redactor {
  const known = new Set<string>();
  for (const name of names) collect(name, known, 'field');
  for (const source of sources) collect(source, known, 'none');
  const escaped = [...known].sort((a, b) => b.length - a.length).slice(0, 200).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const namesPattern = escaped.length ? re(`(?<![\\p{L}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{N}])`) : null;

  const text = (input: string) => {
    const out = redactPatterns(input);
    return namesPattern ? out.replace(namesPattern, MASK) : out;
  };
  const value = (input: unknown, depth = 0): unknown => {
    if (typeof input === 'string') return text(input);
    if (!input || typeof input !== 'object') return input;
    if (depth > 30) return '[quá sâu]';
    if (Array.isArray(input)) return input.map((x) => value(x, depth + 1));
    return Object.fromEntries(Object.entries(input).map(([key, child]) => [
      redactPatterns(key),
      isSecretKey(key) ? (child === null || child === undefined || child === '' ? child : MASK)
        : isPiiKey(key) || isPiiBox(key) ? maskLeaves(child)
          : value(child, depth + 1),
    ]));
  };
  return { text, value: (input) => value(input) };
}
