import { useCallback, useState } from "react";
import { heatmapGrid, niceMax, shortDay } from "./metrics";

// Biểu đồ SVG tự vẽ: bộ cài là một file index.html nên không kéo thêm thư viện. Mọi thành phần chỉ nhận dữ liệu qua props.
const SERIES_A = "var(--primary)";
const SERIES_B = "var(--warning)";
const GRID = "var(--border)";
const INK = "var(--muted-foreground)";

const nf = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });

// viewBox phải bằng bề rộng thật: để cố định rồi kéo w-full thì chữ, nét và chiều cao phóng theo màn hình.
function useWidth(initial: number) {
  const [width, setWidth] = useState(initial);
  const ref = useCallback((el: HTMLDivElement) => {
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width)); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
export function LineChart({ points, label = "Biểu đồ đường" }: { points: { x: string; y: number }[]; label?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth(640);
  const H = 220, L = 38, R = 10, T = 10, B = 22;
  if (!points.length) return null;
  const max = niceMax(Math.max(...points.map((p) => p.y)));
  const px = (i: number) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const py = (v: number) => T + (1 - v / max) * (H - T - B);
  const line = points.map((p, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ");
  const area = `${line} L${px(points.length - 1).toFixed(1)},${py(0)} L${px(0).toFixed(1)},${py(0)} Z`;
  // Mỗi nhãn ngày cách nhau khoảng 90px.
  const steps = Math.max(1, Math.min(points.length - 1, Math.floor((W - L - R) / 90)));
  const labelAt = [...new Set(Array.from({ length: steps + 1 }, (_, i) => Math.round((i * (points.length - 1)) / steps)))];
  const h = hover === null ? null : points[hover];

  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.length} ngày, cao nhất ${nf(Math.max(...points.map((p) => p.y)))}`} className="w-full">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W - R} y1={py(max * f)} y2={py(max * f)} stroke={GRID} />
          <text x={L - 6} y={py(max * f) + 4} textAnchor="end" fontSize="11" fill={INK}>{nf(max * f)}</text>
        </g>
      ))}
      <path d={area} fill={SERIES_A} opacity="0.1" />
      <path d={line} fill="none" stroke={SERIES_A} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {labelAt.map((i) => <text key={i} x={px(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="11" fill={INK}>{shortDay(points[i].x)}</text>)}
      {h && hover !== null && (
        <g pointerEvents="none">
          <line x1={px(hover)} x2={px(hover)} y1={T} y2={H - B} stroke={INK} strokeDasharray="3 3" />
          <circle cx={px(hover)} cy={py(h.y)} r="4" fill={SERIES_A} stroke="var(--card)" strokeWidth="2" />
          <text x={Math.min(Math.max(px(hover), L + 50), W - R - 50)} y={T + 12} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--foreground)">{shortDay(h.x)}: {nf(h.y)}</text>
        </g>
      )}
      <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - box.left) / box.width;
          setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
        }} />
    </svg>
    </div>
  );
}

export function StackedBars({ rows, labels, label = "Biểu đồ cột chồng" }: { rows: { x: string; a: number; b: number }[]; labels: [string, string]; label?: string }) {
  const [ref, W] = useWidth(640);
  const H = 180, L = 38, R = 10, T = 10, B = 22;
  if (!rows.length) return null;
  const max = niceMax(Math.max(...rows.map((r) => r.a + r.b)));
  const slot = (W - L - R) / rows.length;
  const bar = Math.min(24, slot - 2);   // ≤24px, chừa 2px giữa các cột
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  return (
    <div ref={ref}>
      <div className="mb-1 flex gap-4 text-xs text-muted-foreground">
        {[[labels[0], SERIES_A], [labels[1], SERIES_B]].map(([name, color]) => (
          <span key={name} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: color }} />{name}</span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${labels[0]} và ${labels[1]} trong ${rows.length} ngày`} className="w-full">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke={GRID} />
            <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill={INK}>{nf(max * f)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const x = L + i * slot + (slot - bar) / 2;
          return (
            <g key={r.x}>
              <title>{`${shortDay(r.x)}: ${labels[0]} ${nf(r.a)}, ${labels[1]} ${nf(r.b)}`}</title>
              <rect x={x} y={y(r.a)} width={bar} height={Math.max(0, y(0) - y(r.a))} fill={SERIES_A} rx="3" />
              {r.b > 0 && <rect x={x} y={y(r.a + r.b)} width={bar} height={Math.max(0, y(r.a) - y(r.a + r.b) - 2)} fill={SERIES_B} rx="3" />}
              {(i === 0 || i === rows.length - 1) && <text x={x + bar / 2} y={H - 6} textAnchor={i === 0 ? "start" : "end"} fontSize="11" fill={INK}>{shortDay(r.x)}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Heatmap({ grid, label = "Giờ follower online" }: { grid: ReturnType<typeof heatmapGrid>; label?: string }) {
  const [ref, W] = useWidth(612);
  if (!grid.days.length) return null;
  const L = 36, T = 16, cellH = 18, gap = 2;
  const cellW = (W - L) / 24 - gap, H = T + grid.days.length * (cellH + gap);
  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${grid.days.length} ngày × 24 giờ, nhiều nhất ${nf(grid.max)} follower`} className="w-full">
      {[0, 6, 12, 18, 23].map((hr) => <text key={hr} x={L + hr * (cellW + gap) + cellW / 2} y={11} textAnchor="middle" fontSize="11" fill={INK}>{hr}h</text>)}
      {grid.days.map((day, r) => (
        <g key={day}>
          <text x={L - 6} y={T + r * (cellH + gap) + cellH / 2 + 4} textAnchor="end" fontSize="11" fill={INK}>{shortDay(day)}</text>
          {grid.cells[r].map((v, c) => (
            <rect key={c} x={L + c * (cellW + gap)} y={T + r * (cellH + gap)} width={cellW} height={cellH} rx="3"
              fill={v ? SERIES_A : "var(--muted)"} opacity={v ? 0.2 + 0.8 * (v / grid.max) : 1}>
              <title>{`${shortDay(day)} lúc ${c}h: ${nf(v)} follower`}</title>
            </rect>
          ))}
        </g>
      ))}
    </svg>
    </div>
  );
}

export function HBars({ rows, format = nf, label = "Biểu đồ thanh ngang" }: { rows: { label: string; value: number }[]; format?: (n: number) => string; label?: string }) {
  const [ref, W] = useWidth(420);
  if (!rows.length) return null;
  const L = 110, R = 56, row = 24;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${W} ${rows.length * row}`} role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} ${format(r.value)}`).join(", ")}`} className="w-full">
      {rows.map((r, i) => (
        <g key={r.label}>
          <text x={L - 8} y={i * row + 15} textAnchor="end" fontSize="12" fill="var(--foreground)">{r.label.length > 16 ? `${r.label.slice(0, 15)}…` : r.label}</text>
          <rect x={L} y={i * row + 4} width={Math.max(2, (r.value / max) * (W - L - R))} height={14} rx="3" fill={SERIES_A} />
          <text x={L + Math.max(2, (r.value / max) * (W - L - R)) + 6} y={i * row + 15} fontSize="12" fill={INK}>{format(r.value)}</text>
        </g>
      ))}
    </svg>
    </div>
  );
}
