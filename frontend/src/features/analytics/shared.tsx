import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { useRemote } from "@/shared/lib/use-remote";
import { api, get } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { engagementRate, lastDays, periodChange, shortDay } from "./metrics";
import type { Summary, SyncStatus } from "./types";

// Phần dùng chung của các tab Phân tích (TikTok, Facebook).

const RANGES: [number, string][] = [[7, "7 ngày"], [28, "28 ngày"], [60, "60 ngày"], [0, "Tất cả"]];
const POLL_MS = 3000;
const TERMINAL = ["done", "failed", "dead", "cancelled"];

export const nf = (n: number) => n.toLocaleString("vi-VN");
export const percent = (v: number) => `${(v * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
export const selectClass = "h-9 rounded-lg border border-input bg-card px-2.5 text-sm";

/**
 * Nạp số liệu và chạy "Lấy số liệu ngay" cho một nền tảng.
 * `base` = "/api/analytics/tiktok" hoặc ".../facebook"; `idParam` = tên tham số id ("account" hoặc "page").
 * Lấy gấp đôi khoảng đang xem để so với kỳ trước.
 */
export function useAnalyticsSource({ base, idParam, id, doneText }: { base: string; idParam: string; id: string; doneText: string }) {
  const [range, setRange] = useState(60);

  // Việc đang chờ: nhớ cả id lúc bấm, để đổi tài khoản/Page giữa chừng vẫn hỏi đúng việc.
  const [sync, setSync] = useState<{ taskId: string; id: string } | null>(null);

  // Phản hồi tới trễ của lựa chọn cũ (đổi nhanh) không được ghi đè lựa chọn hiện tại.
  const read = useCallback((signal: AbortSignal) => id
    ? get<Summary>(base + "?" + idParam + "=" + encodeURIComponent(id) + "&days=" + (range ? range * 2 : 0), signal)
    : Promise.resolve(null), [base, idParam, id, range]);
  const { data: summary = null, error = "", reload: load } = useRemote(read);

  // Hỏi trạng thái việc tới khi xong rồi nạp lại. Việc không còn là việc mới nhất (đã bị dọn hoặc có việc mới hơn) cũng coi là xong, để nút không kẹt.
  useEffect(() => {
    if (!sync) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let finished = false;
      try {
        const { task } = await api<SyncStatus>("GET", `${base}/status?${idParam}=${encodeURIComponent(sync.id)}`);
        if (stopped) return;
        if (task?.id === sync.taskId && TERMINAL.includes(task.status)) {
          toast(task.status === "done" ? doneText : `Lấy số liệu thất bại: ${task.error ?? task.status}`);
          finished = true;
        } else if (task?.id !== sync.taskId) finished = true;
      } catch { /* mất mạng một nhịp thì hỏi lại */ }
      if (finished) { setSync(null); void load(); return; }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [sync, base, idParam, doneText, load]);

  const startSync = async () => {
    try {
      const { taskId } = await api<{ taskId: string }>("POST", `${base}/sync`, { [idParam]: id });
      setSync({ taskId, id });
      toast("Đã xếp việc lấy số liệu, mất khoảng 1–2 phút");
    } catch (e) { toast((e as Error).message); }
  };

  const view = useMemo(() => {
    if (!summary || (!summary.days.length && !summary.posts.length)) return null;
    const shown = range ? lastDays(summary.days, range) : summary.days;
    const change = (metric: string) => range ? periodChange(summary.days, metric, range) : null;
    const followers = shown.findLast(day => typeof day.followers === "number")?.followers;
    return { shown, change, followers: typeof followers === "number" ? followers : undefined };
  }, [summary, range]);

  return { summary, view, error, range, setRange, syncing: sync !== null, startSync };
}

export function AnalyticsControls({ source, emptyText, children }: {
  source: ReturnType<typeof useAnalyticsSource>;
  emptyText: string;
  children: React.ReactNode;
}) {
  const { summary, view, error, range, setRange, syncing, startSync } = source;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <select aria-label="Khoảng ngày" value={range} onChange={(e) => setRange(Number(e.target.value))} className={selectClass}>
          {RANGES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
        <Button variant="default" onClick={startSync} disabled={syncing}>{syncing ? "Đang lấy số liệu…" : "Lấy số liệu ngay"}</Button>
        <span className="text-xs text-muted-foreground">
          {summary?.updatedAt ? `Cập nhật lúc ${when(summary.updatedAt)} · tự lấy lại mỗi ngày` : "Chưa lấy số liệu lần nào"}
        </span>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {summary?.lastImport && !summary.lastImport.ok && <Alert variant="error">Lần lấy số liệu gần nhất lỗi: {summary.lastImport.error}</Alert>}
      {!summary && !error && <Card className="text-sm text-muted-foreground">Đang tải số liệu…</Card>}
      {summary && !view && <Card className="text-sm text-muted-foreground">{emptyText}</Card>}
    </>
  );
}

export function Delta({ pct, previous }: { pct: number | null; previous: number }) {
  if (pct === null) return <div className="text-xs text-muted-foreground">{previous === 0 ? "Chưa có kỳ trước" : "—"}</div>;
  return <div className={cn("text-xs", pct > 0 ? "text-success" : pct < 0 ? "text-destructive" : "text-muted-foreground")}>{pct > 0 ? "▲" : pct < 0 ? "▼" : "•"} {Math.abs(pct)}% so với kỳ trước</div>;
}

/** Ô KPI: nhãn, số lớn và một dòng phụ. */
export function Kpi({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <Card className="p-3 md:px-4 md:py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {children}
    </Card>
  );
}

type SortKey = "views" | "likes" | "comments" | "shares" | "rate" | "postedOn";
type Post = Summary["posts"][number];
const sortValue = (p: Post, key: SortKey) => key === "rate" ? engagementRate(p) : key === "postedOn" ? Date.parse(p.postedOn) : p[key] ?? -1;

/** Bảng top bài, sắp xếp được bằng chuột và bàn phím. `likesLabel`: "Tim" (TikTok) hoặc "Reaction" (Facebook). */
export function PostsTable({ posts, noun, likesLabel }: { posts: Post[]; noun: string; likesLabel: string }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "views", dir: -1 });
  const sorted = [...posts].sort((a, b) => (sortValue(a, sort.key) - sortValue(b, sort.key)) * sort.dir);
  const head = (key: SortKey, text: string) => (
    <Th className="whitespace-nowrap" aria-sort={sort.key === key ? (sort.dir === -1 ? "descending" : "ascending") : "none"}>
      <button type="button" className="cursor-pointer uppercase tracking-wide hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
        {text}{sort.key === key ? (sort.dir === -1 ? " ↓" : " ↑") : ""}
      </button>
    </Th>
  );
  return (
    <Card className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-semibold">Top {noun}</h3>
      {sorted.length === 0 ? <p className="m-0 text-sm text-muted-foreground">Chưa có {noun} nào trong dữ liệu.</p> : (
        <Table>
          <thead><tr><Th>Tiêu đề</Th>{head("postedOn", "Ngày đăng")}{head("views", "View")}{head("likes", likesLabel)}{head("comments", "Bình luận")}{head("shares", "Chia sẻ")}{head("rate", "Tương tác")}</tr></thead>
          <tbody>
            {sorted.slice(0, 10).map((p) => (
              <tr key={p.id}>
                <Td className="max-w-[320px] truncate"><a href={p.url} target="_blank" rel="noreferrer" className="text-primary hover:underline" title={p.title}>{p.title || p.id}</a></Td>
                <Td className="whitespace-nowrap">{shortDay(p.postedOn)}</Td>
                <Td className="tabular-nums">{p.views === null ? "chưa đo" : nf(p.views)}</Td><Td className="tabular-nums">{nf(p.likes)}</Td>
                <Td className="tabular-nums">{nf(p.comments)}</Td><Td className="tabular-nums">{nf(p.shares)}</Td>
                <Td className="tabular-nums">{p.views === null ? "—" : percent(engagementRate(p))}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
