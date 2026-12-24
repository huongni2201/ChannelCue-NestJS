import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { cn } from "@/shared/lib/utils";
import { Heatmap, HBars, LineChart, StackedBars } from "./charts";
import { heatmapGrid, lastDays, periodChange, sum } from "./metrics";
import { Delta, Kpi, nf, percent, PostsTable, RANGES, selectClass, useAnalyticsSource, when } from "./shared";

const GENDER: Record<string, string> = { Male: "Nam", Female: "Nữ", Other: "Khác" };
const regionName = (code: string) => {
  if (code === "Others") return "Khác";
  try { return new Intl.DisplayNames(["vi"], { type: "region" }).of(code) ?? code; } catch { return code; }
};

export function TikTokAnalyticsTab() {
  const { state } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === "tiktok");
  const [accountId, setAccountId] = useState("");
  const [range, setRange] = useState(60);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);

  const { summary, error, syncing, startSync } = useAnalyticsSource({ base: "/api/analytics/tiktok", idParam: "account", id: accountId, range, doneText: "Đã cập nhật số liệu TikTok" });

  const view = useMemo(() => {
    if (!summary) return null;
    const shown = range ? lastDays(summary.days, range) : summary.days;
    const change = (metric: string) => range ? periodChange(summary.days, metric, range) : null;
    const followers = [...shown].reverse().find((d) => typeof d.followers === "number")?.followers as number | undefined;
    return { shown, change, followers, followerGain: sum(shown, "followers_delta") };
  }, [summary, range]);

  if (!accounts.length) {
    return <Card className="text-sm text-muted-foreground">Chưa có tài khoản TikTok. Thêm tài khoản TikTok ở mục Tài khoản (Thiết lập) để xem số liệu.</Card>;
  }

  const empty = summary && !summary.days.length && !summary.posts.length;

  return (
    <div className="grid gap-4">
      <Card className="flex flex-wrap items-center gap-3">
        <select aria-label="Tài khoản TikTok" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={selectClass}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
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
      {empty && <Card className="text-sm text-muted-foreground">Chưa có số liệu. Bấm “Lấy số liệu ngay” để app tự vào TikTok Studio và lấy về.</Card>}

      {summary && view && !empty && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {([["views", "View"], ["likes", "Tim"], ["comments", "Bình luận"], ["shares", "Chia sẻ"]] as const).map(([metric, text]) => {
              const c = view.change(metric);
              return <Kpi key={metric} label={text} value={nf(sum(view.shown, metric))}>{c && <Delta pct={c.pct} previous={c.previous} />}</Kpi>;
            })}
            <Kpi label="Follower" value={view.followers === undefined ? "—" : nf(view.followers)}>
              <div className={cn("text-xs", view.followerGain > 0 ? "text-success" : "text-muted-foreground")}>{view.followerGain > 0 ? "+" : ""}{nf(view.followerGain)} trong kỳ</div>
            </Kpi>
          </div>

          <Card>
            <h3 className="mb-2 text-sm font-semibold">View theo ngày</h3>
            <LineChart points={view.shown.map((d) => ({ x: String(d.day), y: Number(d.views) || 0 }))} label="View theo ngày" />
          </Card>

          {view.shown.some((d) => typeof d.new_viewers === "number" && (Number(d.new_viewers) || Number(d.returning_viewers))) && (
            <Card>
              <h3 className="mb-2 text-sm font-semibold">Người xem mới và quay lại</h3>
              <StackedBars labels={["Người xem mới", "Quay lại"]} label="Người xem mới và quay lại"
                rows={view.shown.filter((d) => typeof d.new_viewers === "number").map((d) => ({ x: String(d.day), a: Number(d.new_viewers) || 0, b: Number(d.returning_viewers) || 0 }))} />
            </Card>
          )}

          <PostsTable posts={summary.posts} noun="video" likesLabel="Tim" />

          {summary.activity.length > 0 && (
            <Card className="overflow-x-auto">
              <h3 className="mb-2 text-sm font-semibold">Giờ follower online (7 ngày gần nhất)</h3>
              <div className="min-w-[560px]"><Heatmap grid={heatmapGrid(summary.activity)} /></div>
            </Card>
          )}

          {(summary.territory.length > 0 || summary.gender.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <h3 className="mb-2 text-sm font-semibold">Quốc gia của follower</h3>
                <HBars label="Quốc gia của follower" format={percent}
                  rows={[...summary.territory].sort((a, b) => (a.key === "Others" ? 1 : b.key === "Others" ? -1 : b.value - a.value)).slice(0, 8).map((r) => ({ label: regionName(r.key), value: r.value }))} />
              </Card>
              <Card>
                <h3 className="mb-2 text-sm font-semibold">Giới tính follower</h3>
                <HBars label="Giới tính follower" format={percent} rows={summary.gender.map((r) => ({ label: GENDER[r.key] ?? r.key, value: r.value }))} />
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
