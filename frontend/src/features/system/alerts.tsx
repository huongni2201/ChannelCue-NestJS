import { TITLES } from "@shared/nav";
import { AI_PURPOSES, taskProvider } from "@shared/ai-video-provider";
import { useCallback, useEffect } from "react";
import { useApp } from "@/dashboard/app-context";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { REFRESH_EVENT } from "@/dashboard/badge-events";
import { navigateTo } from "@/dashboard/navigation";
import { Card } from "@/shared/ui/card";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/badge";
import { read as readStudio, type Results } from "@/features/video-studio/api";
import type { Report } from "./ai-usage";
import { api as chatApi } from "@/features/chat-hub/api";
import { dateTime } from "@/shared/lib/time";

type Notice = { id: string; title: string; message: string; level: "error" | "warn"; page: string };
type SystemHealth = { apps?: Record<string,{ ok: boolean }> };
const readHealth = (signal: AbortSignal) => get<SystemHealth>("/api/alerts/status", signal);

export function AlertsTab() {
  const { state, error, reload } = useApp();
  const health = useRemote(readHealth, 10_000);
  const chat = useRemote(chatApi.status.get, 10_000);
  const sheetSync = useRemote(chatApi.sheets.health, 30_000);
  const studioRead = useCallback((signal: AbortSignal) => readStudio<Results>("results", signal), []);
  const studio = useRemote(studioRead, 10_000);
  const queueRead = useCallback((signal: AbortSignal) => get<{ byStatus?: Record<string, number>; tickers?: {name: string; label?: string; lastError?: unknown}[] }>("/api/tasks/stats", signal), []);
  const queue = useRemote(queueRead, 10_000);
  const usageRead = useCallback((signal: AbortSignal) => get<Report>("/api/ai-usage?days=1", signal), []);
  const aiUsage = useRemote(usageRead, 30_000);
  const notices: Notice[] = [];
  const add = (notice: Notice) => notices.push(notice);
  if (state?.agyReady === false && AI_PURPOSES.some(id => taskProvider(state.settings, id) === "agy")) add({ id: "agy", title: "Chưa cài Antigravity (agy)", message: "Cài agy hoặc đổi nhà cung cấp cho các tác vụ dùng agy", level: "error", page: "settings" });
  if (state?.codexReady === false && AI_PURPOSES.some(id => taskProvider(state.settings, id) === "codex")) add({ id: "codex", title: "Chưa cài Codex CLI", message: "Cài Codex CLI hoặc đổi nhà cung cấp cho các tác vụ dùng Codex", level: "error", page: "settings" });
  for (const a of state?.accounts ?? []) {
    if (a.health && a.health.status !== "ok") add({ id: "health:"+a.id, title: a.label, message: a.health.note || a.health.status, level: "error", page: "accounts" });
    else if (a.status === "bad" || a.status === "blocked") add({ id: "account:"+a.id, title: a.label, message: a.statusText || "Tài khoản cần kiểm tra", level: "error", page: "accounts" });
  }
  for (const [id, item] of Object.entries(health.data?.apps ?? {})) if (!item.ok) add({ id: "module:"+id, title: "Module " + id, message: "Chưa sẵn sàng", level: "error", page: "logs" });
  for (const [id, channel] of Object.entries(chat.data?.channels ?? {})) if (/lỗi|mất phiên|mất kết nối|hết hạn|từ chối/i.test(channel)) add({ id: "channel:"+id, title: id, message: channel, level: "error", page: "chat-hub:connections" });
  if (chat.data?.failedMessages?.count) add({ id: "chat-incoming", title: "Tin khách xử lý hỏng", message: chat.data.failedMessages.count + " tin chưa vào được hộp thư. Lỗi gần nhất: " + chat.data.failedMessages.error, level: "error", page: "chat-hub" });
  if (chat.data?.apiError) add({ id: "chat-api", title: "AI Kênh Chat", message: chat.data.apiError, level: "error", page: "chat-hub:reply-settings" });
  [...(sheetSync.data?.sheets ?? []), ...(sheetSync.data?.standaloneSheets ?? [])].forEach((sheet, i) => {
    if (!sheet.warning) return;
    const last = sheet.lastSyncAt ? "Đồng bộ thành công lần cuối " + dateTime(sheet.lastSyncAt) : "Chưa đồng bộ thành công";
    add({ id: "sheet:" + i, title: "Google Sheet không đồng bộ được", message: [sheet.error, last].filter(Boolean).join(". "), level: "error", page: "chat-hub:documents" });
  });
  for (const post of state?.posts ?? []) {
    if (!post || typeof post !== "object") continue;
    const p = post as { id?: string; status?: string; content?: string };
    if (p.status === "failed" || p.status === "partial") add({ id: "post:"+p.id, title: "Đăng bài cần xử lý", message: (p.content || "").slice(0,120) || p.id || "", level: "warn", page: "calendar" });
  }
  for (const job of studio.data?.recentJobs ?? []) if (job.status === "error") add({ id: "render:"+job.id, title: job.description || "Dựng video lỗi", message: job.error || "Xem kết quả render", level: "error", page: "video-studio" });
  for (const ticker of queue.data?.tickers ?? []) if (ticker.lastError) add({ id: "ticker:"+ticker.name, title: ticker.label || ticker.name, message: String(ticker.lastError), level: "error", page: "orchestrator" });
  const failed = (queue.data?.byStatus?.failed ?? 0) + (queue.data?.byStatus?.dead ?? 0);
  if (failed) add({ id: "queue-failed", title: "Hàng đợi có lỗi", message: failed + " tác vụ thất bại", level: "warn", page: "orchestrator" });
  if (state?.bridge.queued) add({ id: "bridge", title: "Trình duyệt", message: state.bridge.queued + " việc đang chờ chạy", level: "warn", page: "jobs" });
  if (aiUsage.data?.dailyBudget && aiUsage.data.today) for (const key of (["tokens","api_calls","browser_tasks"] as const)) {
    const limit = aiUsage.data.dailyBudget[key], used = aiUsage.data.today[key];
    if (limit > 0 && used >= limit) add({ id: "budget:"+key, title: "AI đạt ngưỡng cảnh báo", message: key + ": " + used + "/" + limit, level: "warn", page: "ai-usage" });
  }
  const refresh = useCallback(() => void Promise.all([reload(), health.reload(), chat.reload(), sheetSync.reload(), studio.reload(), queue.reload(), aiUsage.reload()]), [reload, health.reload, chat.reload, sheetSync.reload, studio.reload, queue.reload, aiUsage.reload]);
  useEffect(() => {
    window.addEventListener(REFRESH_EVENT, refresh);
    return () => window.removeEventListener(REFRESH_EVENT, refresh);
  }, [refresh]);
  const errors = notices.filter(n => n.level === "error").length;
  const unavailable = error || health.error || chat.error || sheetSync.error || studio.error || queue.error || aiUsage.error;
  const loading = !state || health.loading || chat.loading || sheetSync.loading || studio.loading || queue.loading || aiUsage.loading;

  return <section className="grid gap-4">
    {notices.length > 0 && <p className="text-muted-foreground"><b className="font-semibold text-foreground">{errors} lỗi cần xử lý, {notices.length - errors} việc cần theo dõi.</b> Lấy từ tài khoản, kênh chat, bài đăng và các module.</p>}
    {unavailable && <Card role="alert" className="text-destructive">Một số nguồn chưa tải được: {unavailable} <Button onClick={refresh}>Thử lại</Button></Card>}
    {loading && <p role="status">Đang tải cảnh báo…</p>}
    {!loading && !unavailable && !notices.length && <Card className="text-success">Hiện không có cảnh báo cần xử lý.</Card>}
    {notices.length > 0 && <Card className="divide-y divide-border py-0">{notices.map(n => <div key={n.id} className="flex flex-wrap items-center gap-3 py-3">
      <Badge variant={n.level} className="w-20 justify-center">{n.level === "error" ? "Lỗi" : "Theo dõi"}</Badge>
      <div className="min-w-0 flex-1 max-sm:basis-[60%]"><h3 className="font-semibold">{n.title}</h3><p className="break-words text-sm text-muted-foreground">{n.message}</p></div>
      <Button size="sm" aria-label={`Mở ${TITLES[n.page] ?? n.page} để xử lý: ${n.title}`} onClick={() => navigateTo(n.page)}>Mở {TITLES[n.page] ?? n.page}</Button>
    </div>)}</Card>}
  </section>;
}
