// Hàm thuần cho tab Phân tích. Không import gì để test chạy thẳng bằng Node.

/** "2026-11-07" → "7/11" */
export const shortDay = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;

type Day = Record<string, string | number>;

/** Tổng một metric qua các ngày; ngày thiếu metric tính là 0. */
export function sum(days: Day[], metric: string): number {
  return days.reduce((total, d) => total + (typeof d[metric] === "number" ? (d[metric] as number) : 0), 0);
}

const DAY_MS = 86_400_000;
const dayNo = (iso: unknown) => Math.floor(Date.parse(`${String(iso)}T00:00:00Z`) / DAY_MS);

/** Các dòng nằm trong `size` ngày lịch cuối (tính từ ngày mới nhất có dữ liệu), kể cả khi dữ liệu có khoảng trống. */
export function lastDays<T extends { day?: unknown }>(days: T[], size: number): T[] {
  if (!days.length) return [];
  const latest = Math.max(...days.map((d) => dayNo(d.day)));
  return days.filter((d) => dayNo(d.day) > latest - size);
}

/** `size` ngày lịch cuối so với `size` ngày lịch liền trước. `pct` làm tròn %, null khi kỳ trước bằng 0. */
export function periodChange(days: Day[], metric: string, size: number): { current: number; previous: number; pct: number | null } {
  const latest = days.length ? Math.max(...days.map((d) => dayNo(d.day))) : 0;
  const current = sum(days.filter((d) => dayNo(d.day) > latest - size), metric);
  const previous = sum(days.filter((d) => dayNo(d.day) <= latest - size && dayNo(d.day) > latest - 2 * size), metric);
  return { current, previous, pct: previous === 0 ? null : Math.round(((current - previous) / previous) * 100) };
}

export function engagementRate(p: { views: number | null; likes: number; comments: number; shares: number }): number {
  return p.views && p.views > 0 ? (p.likes + p.comments + p.shares) / p.views : 0;
}

/** Làm tròn lên 1, 2, 5 × 10ⁿ để trục biểu đồ có số đẹp. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(v));
  const f = v / unit;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * unit;
}

/** Hàng = ngày (cũ → mới), cột = 24 giờ; giờ không có dữ liệu là 0. */
export function heatmapGrid(activity: { day: string; hour: number; value: number }[]): { days: string[]; cells: number[][]; max: number } {
  const days = [...new Set(activity.map((a) => a.day))].sort();
  const cells = days.map(() => new Array<number>(24).fill(0));
  let max = 0;
  for (const a of activity) {
    if (a.hour < 0 || a.hour > 23) continue;
    cells[days.indexOf(a.day)][a.hour] = a.value;
    max = Math.max(max, a.value);
  }
  return { days, cells, max };
}
