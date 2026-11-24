import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/app-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Heatmap, HBars, LineChart, StackedBars } from "./charts";
import { engagementRate, heatmapGrid, lastDays, periodChange, sum } from "./metrics";
import type { Summary, SyncStatus } from "./types";

const RANGES: [number, string][] = [[7, "7 ngày"], [28, "28 ngày"], [60, "60 ngày"], [0, "Tất cả"]];
const POLL_MS = 3000;
const TERMINAL = ["done", "failed", "dead", "cancelled"];
const GENDER: Record<string, string> = { Male: "Nam", Female: "Nữ", Other: "Khác" };

const nf = (n: number) => n.toLocaleString("vi-VN");
const percent = (v: number) => `${(v * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
const shortDay = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;
const regionName = (code: string) => {
  if (code === "Others") return "Khác";
  try { return new Intl.DisplayNames(["vi"], { type: "region" }).of(code) ?? code; } catch { return code; }
};

type SortKey = "views" | "likes" | "comments" | "shares" | "rate" | "postedOn";
type Post = Summary["posts"][number];
const sortValue = (p: Post, key: SortKey) => key === "rate" ? engagementRate(p) : key === "postedOn" ? Date.parse(p.postedOn) : p[key];

export function TikTokAnalyticsTab() {
  const { state } = useApp();
  const accounts = (state?.accounts ?? []).filter((a) => a.platform === "tiktok");
  const [accountId, setAccountId] = useState("");
  const [range, setRange] = useState(60);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  // Việc đang chờ: nhớ cả tài khoản lúc bấm, để đổi tài khoản giữa chừng vẫn hỏi đúng việc.
  const [sync, setSync] = useState<{ taskId: string; accountId: string } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "views", dir: -1 });

  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);

  // Lấy gấp đôi khoảng đang xem để so với kỳ trước.
  // Phản hồi tới trễ của lựa chọn cũ (đổi tài khoản/khoảng ngày nhanh) không được ghi đè lựa chọn hiện tại.
  const latestRequest = useRef(0);
  const load = useCallback(async () => {
    if (!accountId) return;
    const mine = ++latestRequest.current;
    try {
      const data = await api<Summary>("GET", `/api/analytics/tiktok?account=${encodeURIComponent(accountId)}&days=${range ? range * 2 : 0}`);
      if (mine === latestRequest.current) { setSummary(data); setError(""); }
    } catch (e) { if (mine === latestRequest.current) setError((e as Error).message); }
  }, [accountId, range]);
  useEffect(() => { setSummary(null); void load(); }, [load]);

  // Sau khi bấm "Lấy số liệu ngay": hỏi trạng thái việc tới khi xong rồi nạp lại số liệu.
  // Việc không còn là việc mới nhất của tài khoản (đã bị dọn hoặc có việc mới hơn) cũng coi là đã xong, để nút không kẹt.
  useEffect(() => {
    if (!sync) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let finished = false;
      try {
        const { task } = await api<SyncStatus>("GET", `/api/analytics/tiktok/status?account=${encodeURIComponent(sync.accountId)}`);
        if (stopped) return;
        if (task?.id === sync.taskId && TERMINAL.includes(task.status)) {
          toast(task.status === "done" ? "Đã cập nhật số liệu TikTok" : `Lấy số liệu thất bại: ${task.error ?? task.status}`);
          finished = true;
        } else if (task?.id !== sync.taskId) finished = true;
      } catch { /* mất mạng một nhịp thì hỏi lại */ }
      if (finished) { setSync(null); void load(); return; }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [sync, load]);

  const startSync = async () => {
    try {
      const { taskId } = await api<{ taskId: string }>("POST", "/api/analytics/tiktok/sync", { account: accountId });
      setSync({ taskId, accountId });
      toast("Đã xếp việc lấy số liệu, mất khoảng 1–2 phút");
    } catch (e) { toast((e as Error).message); }
  };

  const view = useMemo(() => {
    if (!summary) return null;
    const shown = range ? lastDays(summary.days, range) : summary.days;
    const change = (metric: string) => range ? periodChange(summary.days, metric, range) : null;
    const followers = [...shown].reverse().find((d) => typeof d.followers === "number")?.followers as number | undefined;
    const posts = [...summary.posts].sort((a, b) => (sortValue(a, sort.key) - sortValue(b, sort.key)) * sort.dir);
    return { shown, change, followers, followerGain: sum(shown, "followers_delta"), posts };
  }, [summary, range, sort]);

  if (!accounts.length) {
    return <Card className="text-sm text-muted-foreground">Chưa có tài khoản TikTok. Thêm tài khoản TikTok ở mục Tài khoản (Thiết lập) để xem số liệu.</Card>;
  }

  const empty = summary && !summary.days.length && !summary.posts.length;
  const syncing = sync !== null;
  const head = (key: SortKey, text: string) => (
    <Th className="whitespace-nowrap" aria-sort={sort.key === key ? (sort.dir === -1 ? "descending" : "ascending") : "none"}>
      <button type="button" className="cursor-pointer uppercase tracking-wide hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
        {text}{sort.key === key ? (sort.dir === -1 ? " ↓" : " ↑") : ""}
      </button>
    </Th>
  );

  return (
    <div className="grid gap-4">
      <Card className="flex flex-wrap items-center gap-3">
        <select aria-label="Tài khoản TikTok" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm">
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
        <select aria-label="Khoảng ngày" value={range} onChange={(e) => setRange(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm">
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
              return (
                <Card key={metric} className="p-3 md:p-4">
                  <div className="text-xs text-muted-foreground">{text}</div>
                  <div className="text-2xl font-semibold tabular-nums">{nf(sum(view.shown, metric))}</div>
                  {c && <Delta pct={c.pct} previous={c.previous} />}
                </Card>
              );
            })}
            <Card className="p-3 md:p-4">
              <div className="text-xs text-muted-foreground">Follower</div>
              <div className="text-2xl font-semibold tabular-nums">{view.followers === undefined ? "—" : nf(view.followers)}</div>
              <div className={cn("text-xs", view.followerGain > 0 ? "text-success" : "text-muted-foreground")}>{view.followerGain > 0 ? "+" : ""}{nf(view.followerGain)} trong kỳ</div>
            </Card>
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

          <Card className="overflow-x-auto">
            <h3 className="mb-2 text-sm font-semibold">Top video</h3>
            {view.posts.length === 0 ? <p className="m-0 text-sm text-muted-foreground">Chưa có video nào trong dữ liệu.</p> : (
              <Table>
                <thead><tr><Th>Tiêu đề</Th>{head("postedOn", "Ngày đăng")}{head("views", "View")}{head("likes", "Tim")}{head("comments", "Bình luận")}{head("shares", "Chia sẻ")}{head("rate", "Tương tác")}</tr></thead>
                <tbody>
                  {view.posts.slice(0, 10).map((p) => (
                    <tr key={p.id}>
                      <Td className="max-w-[320px] truncate"><a href={p.url} target="_blank" rel="noreferrer" className="text-primary hover:underline" title={p.title}>{p.title || p.id}</a></Td>
                      <Td className="whitespace-nowrap">{shortDay(p.postedOn)}</Td>
                      <Td className="tabular-nums">{nf(p.views)}</Td><Td className="tabular-nums">{nf(p.likes)}</Td>
                      <Td className="tabular-nums">{nf(p.comments)}</Td><Td className="tabular-nums">{nf(p.shares)}</Td>
                      <Td className="tabular-nums">{percent(engagementRate(p))}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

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

function Delta({ pct, previous }: { pct: number | null; previous: number }) {
  if (pct === null) return <div className="text-xs text-muted-foreground">{previous === 0 ? "Chưa có kỳ trước" : "—"}</div>;
  return <div className={cn("text-xs", pct > 0 ? "text-success" : pct < 0 ? "text-destructive" : "text-muted-foreground")}>{pct > 0 ? "▲" : pct < 0 ? "▼" : "•"} {Math.abs(pct)}% so với kỳ trước</div>;
}
