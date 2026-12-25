// Chụp bản sao dữ liệu lúc capture và giới hạn kích thước khi lưu.
import { describeDataUri } from './redact.js';

export const byteLength = (value: unknown) => Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value) ?? '');

/** Cắt chuỗi theo byte, kèm dấu cắt và độ dài gốc. */
export function capString(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value) <= maxBytes) return value;
  let keep = Math.min(value.length, maxBytes);
  while (keep > 0 && Buffer.byteLength(value.slice(0, keep)) > maxBytes) keep = Math.floor(keep * 0.8);
  return `${value.slice(0, keep)}…[cắt bớt, gốc ${value.length} ký tự]`;
}

/** Bản sao thuần JSON, không giữ tham chiếu. Nhị phân và data URI chỉ giữ loại + kích thước. */
export function snapshot<T>(value: T, maxChars: number): T {
  try {
    const json = JSON.stringify(value, function (this: Record<string, unknown>, key: string, current: unknown) {
      const original = this[key];
      if (ArrayBuffer.isView(original) || original instanceof ArrayBuffer) return `[binary ${original.byteLength} bytes]`;
      if (typeof current === 'bigint') return current.toString();
      if (current instanceof Error) return { name: current.name, message: current.message };
      if (typeof current !== 'string') return current;
      if (current.startsWith('data:')) return describeDataUri(current);
      return current.length > maxChars ? `${current.slice(0, maxChars)}…[cắt bớt, gốc ${current.length} ký tự]` : current;
    });
    return (json === undefined ? null : JSON.parse(json)) as T;
  } catch {
    return '[không chụp được]' as T;
  }
}

const capLeaves = (value: unknown, cap: number): unknown =>
  typeof value === 'string' ? capString(value, cap)
    : Array.isArray(value) ? value.map((x) => capLeaves(x, cap))
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, capLeaves(v, cap)]))
        : value;

/** Ép một trường có cấu trúc về dưới trần mà giữ nguyên hình dạng: cắt chuỗi con, rồi bỏ bớt phần tử cuối của mảng. */
export function fit<T>(value: T, maxBytes: number): T {
  if (value === null || value === undefined || byteLength(value) <= maxBytes) return value;
  let out = value as unknown;
  for (let cap = maxBytes; cap >= 64 && byteLength(out) > maxBytes; cap = Math.floor(cap / 4)) out = capLeaves(value, cap);
  while (Array.isArray(out) && out.length && byteLength(out) > maxBytes) out = out.slice(0, -1);
  return out as T;
}

/** Payload không cố định hình dạng (request/response): quá trần thì thay bằng bản xem trước dạng chữ. */
export function fitPayload(value: unknown, maxBytes: number): unknown {
  if (value === null || value === undefined || byteLength(value) <= maxBytes) return value;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { truncated: true, originalLength: text.length, preview: capString(text, Math.max(64, Math.floor(maxBytes / 2))) };
}
