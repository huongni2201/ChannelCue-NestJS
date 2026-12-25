// Đổi trạng thái giao diện thành tham số API. Thuần.
import type { TraceFilter } from "@shared/ai-inspector";

export function traceQuery(filter: TraceFilter) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === false) continue;
    const text = value === true ? "1" : String(value).trim();
    if (text) params.set(key, text);
  }
  return params.toString();
}

/** Ngày "yyyy-mm-dd" (giờ máy) thành mốc ms; `to` tính đến hết ngày. */
export function dayRange(from: string, to: string) {
  const day = (iso: string, offset: number) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d + offset).getTime();
  };
  return { from: from ? day(from, 0) : undefined, to: to ? day(to, 1) - 1 : undefined };
}

/** Hồ sơ doanh nghiệp đã lưu thành `Record<string, string>` của PlaygroundDraft; mảng nối bằng "|" như backend đọc. */
export function profileRecord(profile: object | null | undefined): Record<string, string> | null {
  if (!profile) return null;
  return Object.fromEntries(Object.entries(profile)
    .map(([key, value]) => [key, Array.isArray(value) ? value.join("|") : typeof value === "string" ? value : ""])
    .filter(([, value]) => value));
}

/** Lần gọi mở sẵn: lần thành công cuối cùng, không có thì lần cuối. */
export const defaultCall = <T extends { status: "ok" | "error" }>(calls: T[]) =>
  calls.findLast((c) => c.status === "ok") ?? calls.at(-1);
