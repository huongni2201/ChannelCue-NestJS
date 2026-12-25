import { useEffect, useMemo, useState, useCallback } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { api } from "@/dashboard/api";
import { LineChart, StackedBars } from "./charts";
import { lastDays, periodChange, sum } from "./metrics";
import { Delta, Kpi, nf, PostsTable, RANGES, selectClass, useAnalyticsSource, when } from "./shared";
import { LoadFailed } from "@/shared/ui/load-failed";

interface PageInfo { id: string; name: string }

const KPIS = [["views", "Lượt xem"], ["reach", "Người xem"], ["engagements", "Tương tác"], ["follows_new", "Follower mới"], ["follows_lost", "Bỏ follow"]] as const;

export function FacebookAnalyticsTab() {
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [pagesError, setPagesError] = useState("");
  const [pageId, setPageId] = useState("");
  const [range, setRange] = useState(60);

  const loadPages = useCallback(() => {
    setPagesError("");
    api<PageInfo[]>("GET", "/api/analytics/facebook/pages")
      .then((list) => { setPages(list); setPageId((cur) => cur || list[0]?.id || ""); })
      .catch((e) => setPagesError((e as Error).message));
  }, []);
  useEffect(loadPages, [loadPages]);

  const { summary, error, syncing, startSync } = useAnalyticsSource({ base: "/api/analytics/facebook", idParam: "page", id: pageId, range, doneText: "Đã cập nhật số liệu Facebook" });

  const view = useMemo(() => {
    if (!summary) return null;
    const shown = range ? lastDays(summary.days, range) : summary.days;
    const change = (metric: string) => range ? periodChange(summary.days, metric, range) : null;
    const followers = [...shown].reverse().find((d) => typeof d.followers === "number")?.followers as number | undefined;
    return { shown, change, followers };
  }, [summary, range]);

  if (pagesError) return <LoadFailed error={pagesError} retry={loadPages} />;
  if (!pages) return <Card className="text-sm text-muted-foreground">Đang tải danh sách Page…</Card>;
  if (!pages.length) {
    return (
      <Card className="text-sm text-muted-foreground">
        Chưa có Fanpage nào được nối. Nối Fanpage ở Kênh Chat (Zalo · Telegram) bằng Page Access Token có quyền <code>read_insights</code> và <code>pages_read_engagement</code>, rồi quay lại đây.
      </Card>
    );
  }

  const empty = summary && !summary.days.length && !summary.posts.length;

  return (
    <div className="grid gap-4">
      <Card className="flex flex-wrap items-center gap-3">
        <select aria-label="Fanpage" value={pageId} onChange={(e) => setPageId(e.target.value)} className={selectClass}>
          {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label="Khoảng ngày" value={range} onChange={(e) => setRange(Number(e.target.value))} className={selectClass}>
          {RANGES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
        <Button variant="default" onClick={startSync} disabled={syncing}>{syncing ? "Đang lấy số liệu…" : "Lấy số liệu ngay"}</Button>
        <span className="text-xs text-muted-foreground">
          {summary?.updatedAt ? `Cập nhật lúc ${when(summary.updatedAt)} · tự lấy lại mỗi ngày` : "Chưa lấy số liệu lần nào"}
        </span>
      </Card>

      {error && <Alert variant="error">{error}</Alert>}
      {summary?.lastImport && !summary.lastImport.ok && <Alert variant="error">Lần lấy số liệu gần nhất lỗi: {summary.lastImport.error}</Alert>}
      {!summary && !error && <Card className="text-sm text-muted-foreground">Đang tải số liệu…</Card>}
      {empty && <Card className="text-sm text-muted-foreground">Chưa có số liệu. Bấm “Lấy số liệu ngay” để app lấy từ Facebook.</Card>}

      {summary && view && !empty && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {KPIS.map(([metric, text]) => {
              const c = view.change(metric);
              return (
                <Kpi key={metric} label={text} value={nf(sum(view.shown, metric))}>
                  {c && <Delta pct={c.pct} previous={c.previous} />}
                  {metric === "follows_new" && view.followers !== undefined && <div className="text-xs text-muted-foreground">Tổng {nf(view.followers)} follower</div>}
                </Kpi>
              );
            })}
          </div>

          <Card>
            <h3 className="mb-2 text-sm font-semibold">Lượt xem theo ngày</h3>
            <LineChart points={view.shown.map((d) => ({ x: String(d.day), y: Number(d.views) || 0 }))} label="Lượt xem theo ngày" />
          </Card>

          {view.shown.some((d) => Number(d.follows_new) || Number(d.follows_lost)) && (
            <Card>
              <h3 className="mb-2 text-sm font-semibold">Follower mới và bỏ follow</h3>
              <StackedBars labels={["Follower mới", "Bỏ follow"]} label="Follower mới và bỏ follow"
                rows={view.shown.map((d) => ({ x: String(d.day), a: Number(d.follows_new) || 0, b: Number(d.follows_lost) || 0 }))} />
            </Card>
          )}

          <PostsTable posts={summary.posts} noun="bài viết" likesLabel="Reaction" />
        </>
      )}
    </div>
  );
}
