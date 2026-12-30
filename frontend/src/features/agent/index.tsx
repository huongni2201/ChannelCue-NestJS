import { useCallback, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input, Select, Textarea, Checkbox } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { cn } from "@/shared/lib/utils";
import { ConfirmButton } from "@/shared/ui/action-button";
import { dateTime } from "@/shared/lib/time";

const TOOL_LABEL: Record<string, string> = {
  list_channels: "Xem kênh đăng",
  generate_image: "Tạo ảnh", generate_video: "Tạo video", create_post: "Đăng bài", check_posts: "Kiểm tra bài đăng",
  read_group: "Đọc nhóm", engage: "Tương tác", create_campaign: "Tạo chiến dịch", list_campaigns: "Xem chiến dịch",
};
const RUN_LABEL: Record<string, string> = { running: "Đang làm", done: "Xong", failed: "Lỗi", stopped: "Đã dừng" };
const RUN_PILL: Record<string, string> = { running: "bg-warning-soft text-warning", done: "bg-primary-soft text-success", failed: "bg-destructive-soft text-destructive", stopped: "bg-muted text-muted-foreground" };
const LIMITS = [["postsPerDay", "Bài đăng mỗi ngày"], ["commentsPerDay", "Bình luận mỗi ngày"], ["imagesPerDay", "Ảnh mỗi ngày"], ["videosPerDay", "Video mỗi ngày"]] as const;
const EXAMPLES = [
  "Liệt kê các kênh tôi có thể đăng và kiểm tra hộp thư chưa đọc",
  "Tạo 1 ảnh quảng cáo sản phẩm rồi đăng lên trang cá nhân kèm caption hấp dẫn",
  "Làm 1 video 5 giây dọc giới thiệu sản phẩm và đăng vào nhóm phù hợp nhất",
];
const POLL_MS = 3000;

type Limits = Record<(typeof LIMITS)[number][0], number>;
interface AgentStatus {
  approvalLocked?: boolean;
  enabled: boolean; requireApproval: boolean; limits: Limits; brief: string;
  usage: { posts: number; comments: number; images: number; videos: number };
  aiReady?: boolean; aiProvider?: string; aiProblem?: string;
}
interface Step { type?: string; status?: string; tool?: string; thought?: unknown; result?: any; error?: string; text?: unknown }
interface Run { id: string; goal: string; status: string; createdAt: string; taskId?: string; steps: Step[]; error?: string }
interface Task { id: string; goal: string; everyMin: number; lastRunAt?: string }

const errMsg = (e: unknown) => toast((e as Error).message);

export function AgentTab() {
  const [goal, setGoal] = useState("");
  const readRuns = useCallback((signal: AbortSignal) => get<Run[]>("/api/agent/runs", signal), []);
  const readStatus = useCallback((signal: AbortSignal) => get<AgentStatus>("/api/agent", signal), []);
  const readTasks = useCallback((signal: AbortSignal) => get<Task[]>("/api/agent/tasks", signal), []);
  const { data: runs, error: runsError, reload: loadRuns } = useRemote(readRuns, runs => runs?.some(r => r.status === "running") ? POLL_MS : undefined);
  const { data: status, error: statusError, reload: loadStatus } = useRemote(readStatus, runs?.some(r => r.status === "running") ? POLL_MS : undefined);
  const { data: tasks = [], error: tasksError, reload: loadTasks } = useRemote(readTasks);
  const error = statusError || runsError || tasksError;

  const patch = async (body: object, done?: string) => {
    try { await api("PATCH", "/api/agent", body); if (done) toast(done); await loadStatus(); } catch (e) { errMsg(e); }
  };
  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api("POST", "/api/agent/runs", { goal }); setGoal(""); toast("Trợ lý bắt đầu làm"); await loadRuns(); } catch (err) { errMsg(err); }
  };
  const runAction = async (fn: () => Promise<unknown>) => { try { await fn(); await loadRuns(); } catch (e) { errMsg(e); } };

  if (!status) return <p role="status">{error ?? "Đang tải…"} {error && <Button onClick={loadStatus}>Thử lại</Button>}</p>;
  return (
    <div className="grid gap-3.5">
      {error && <p role="alert">{error} <Button onClick={() => void Promise.all([loadStatus(), loadRuns(), loadTasks()])}>Thử lại</Button></p>}
      <Card className="grid gap-1.5">
        <Checkbox checked={status.enabled} onChange={(e) => { void patch({ enabled: e.target.checked }).then(() => loadRuns()); }}><b>{status.enabled ? "Trợ lý đang bật" : "Trợ lý đang tắt"}</b></Checkbox>
        <Checkbox checked={status.requireApproval} disabled={status.approvalLocked} onChange={(e) => { if (e.target.checked || confirm("Trợ lý sẽ tự đăng, tự gửi mà không hỏi lại. Tiếp tục?")) void patch({ requireApproval: e.target.checked }, e.target.checked ? "Trợ lý chỉ soạn nháp, chờ bạn duyệt" : "Trợ lý tự đăng, tự gửi không cần duyệt"); }}>Bài, tin nhắn và bình luận của trợ lý phải chờ tôi duyệt</Checkbox>
        {status.approvalLocked && <div className="text-muted-foreground">Chế độ chăm sóc đang yêu cầu duyệt. Muốn trợ lý tự làm, đổi chế độ sang tự động ở thanh trên.</div>}
        <div className="text-muted-foreground">AI: <b className="text-foreground">{status.aiReady ? (status.aiProvider || "Đã sẵn sàng") : "Chưa cấu hình"}</b></div>
        <UsageLine status={status} />
      </Card>
      {!status.aiReady && <Alert className="my-0">Chưa cấu hình AI ({status.aiProblem || "kiểm tra nhà cung cấp ở Cài đặt"}).</Alert>}

      <form onSubmit={give} className="grid gap-2.5 rounded-xl border bg-card p-4">
        <Textarea aria-label="Việc giao cho trợ lý" rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Giao việc cho trợ lý, ví dụ: tạo video 5 giây giới thiệu sản phẩm rồi đăng vào nhóm phù hợp" />
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => <button key={ex} type="button" onClick={() => setGoal(ex)} className="rounded-lg border px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted-soft hover:text-foreground">{ex}</button>)}
        </div>
        <div className="flex items-center gap-3"><span className="text-muted-foreground">Trợ lý tự quyết và tự làm qua AI, trong giới hạn mỗi ngày.</span><Button type="submit" variant="default" className="ml-auto">Giao việc</Button></div>
      </form>

      <div className="grid gap-3">
        {runs?.length === 0 && <div className="py-6 text-center text-muted-foreground">Chưa giao việc nào. Gõ việc cần làm ở trên.</div>}
        {runs?.map((r) => <RunCard key={r.id} run={r} onStop={() => runAction(() => api("POST", `/api/agent/runs/${r.id}/stop`))} onDelete={() => runAction(() => api("DELETE", `/api/agent/runs/${r.id}`))} />)}
      </div>

      <TasksCard tasks={tasks} reload={loadTasks} />
      <SettingsCard status={status} onSave={(body) => patch(body, "Đã lưu")} />
    </div>
  );
}

function UsageLine({ status: s }: { status: AgentStatus }) {
  const u = s.usage, l = s.limits;
  return <div>Hôm nay: {u.posts}/{l.postsPerDay} bài, {u.comments}/{l.commentsPerDay} bình luận, {u.images}/{l.imagesPerDay} ảnh, {u.videos}/{l.videosPerDay} video</div>;
}

function Media({ result }: { result: any }) {
  const url = result?.url;
  if (typeof url !== "string" || !/^\/media\//.test(url)) return null;
  return /\.(mp4|webm)$/.test(url) ? <video src={url} controls muted className="mt-1.5 max-h-60 max-w-full rounded-lg" /> : <img src={url} alt="" className="mt-1.5 max-h-60 max-w-full rounded-lg" />;
}

/** Lượt chạy cũ có thể lưu object ở chỗ cần chữ: in ra chuỗi thay vì làm sập trang. */
const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value, null, 2));

function StepView({ step: s }: { step: Step }) {
  if (s.type === "final") return <div className="rounded-lg bg-primary-soft p-2.5"><b>Báo cáo</b><p className="m-0 whitespace-pre-wrap">{show(s.text)}</p></div>;
  if (s.type === "error") return <div className="rounded-lg bg-destructive-soft p-2.5"><b>Lỗi định dạng</b> <span className="text-muted-foreground">{s.error}</span></div>;
  return (
    <div className={cn("rounded-lg bg-muted p-2.5", s.status === "failed" && "bg-destructive-soft")}>
      <div className="flex gap-2"><b>{TOOL_LABEL[s.tool ?? ""] || s.tool}</b><span className="text-muted-foreground">{s.status === "running" ? "đang chạy…" : s.status === "failed" ? "lỗi" : s.status === "queued" ? "đã xếp hàng, chưa xong" : ""}</span></div>
      {s.thought ? <div className="text-muted-foreground">{show(s.thought)}</div> : null}
      {s.status === "failed" ? <div className="text-destructive">{s.error}</div> : s.result && (
        <>
          <Media result={s.result} />
          <details><summary className="cursor-pointer">Kết quả</summary><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(s.result, null, 2).slice(0, 3000)}</pre></details>
        </>
      )}
    </div>
  );
}

function RunCard({ run: r, onStop, onDelete }: { run: Run; onStop: () => void; onDelete: () => void }) {
  return (
    <Card className="grid gap-2.5">
      <header className="flex items-center gap-3">
        <div><strong>{r.goal}</strong><div className="text-muted-foreground">{dateTime(r.createdAt)}{r.taskId ? " · việc định kỳ" : ""}</div></div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", RUN_PILL[r.status])}>{RUN_LABEL[r.status] || r.status}</span>
        {r.status === "running" ? <Button size="sm" onClick={onStop}>Dừng</Button> : <ConfirmButton size="sm" variant="ghost" onConfirm={onDelete} />}
      </header>
      <div className="grid gap-2">
        {r.steps.map((s, i) => <StepView key={i} step={s} />)}
        {r.error && <div className="text-destructive">{r.error}</div>}
      </div>
    </Card>
  );
}

function TasksCard({ tasks, reload }: { tasks: Task[]; reload: () => Promise<void> }) {
  const [goal, setGoal] = useState("");
  const [every, setEvery] = useState("1440");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api("POST", "/api/agent/tasks", { goal, everyMin: Number(every) }); setGoal(""); await reload(); } catch (err) { errMsg(err); }
  };
  const remove = async (id: string) => { try { await api("DELETE", `/api/agent/tasks/${id}`); await reload(); } catch (err) { errMsg(err); } };
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Việc định kỳ</summary>
      <div className="mt-3 grid gap-2">
        {tasks.map((t) => (
          <div key={t.id} className="flex items-center gap-3">
            <span>{t.goal}</span>
            <span className="text-muted-foreground">mỗi {t.everyMin >= 60 ? `${t.everyMin / 60} giờ` : `${t.everyMin} phút`}{t.lastRunAt ? `, lần cuối ${dateTime(t.lastRunAt)}` : ""}</span>
            <ConfirmButton size="sm" variant="ghost" className="ml-auto" onConfirm={() => remove(t.id)} />
          </div>
        ))}
        {!tasks.length && <div className="text-muted-foreground">Chưa có việc định kỳ.</div>}
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <Input aria-label="Việc định kỳ" className="min-w-0 flex-1" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Ví dụ: mỗi ngày đăng 1 bài kèm ảnh sản phẩm lên trang cá nhân" />
          <Select aria-label="Lặp lại mỗi" className="w-auto" value={every} onChange={(e) => setEvery(e.target.value)}><option value="360">6 giờ</option><option value="720">12 giờ</option><option value="1440">mỗi ngày</option></Select>
          <Button size="sm">Thêm</Button>
        </form>
      </div>
    </details>
  );
}

function SettingsCard({ status: s, onSave }: { status: AgentStatus; onSave: (body: object) => Promise<void> }) {
  const [limits, setLimits] = useState<Limits>(s.limits);
  const [brief, setBrief] = useState(s.brief);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ brief, limits });
  };
  const lab = "grid gap-1 text-[13px] text-muted-foreground";
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Cài đặt trợ lý</summary>
      <form onSubmit={save} className="mt-3 grid gap-3 md:grid-cols-2">
        {LIMITS.map(([k, t]) => <label key={k} className={lab}>{t}<Input type="number" min={0} value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: Number(e.target.value) })} /></label>)}
        <label className={cn(lab, "md:col-span-2")}>Thông tin thương hiệu, sản phẩm, giọng văn<Textarea rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} /></label>
        <div className="md:col-span-2"><Button type="submit" variant="default" size="sm">Lưu cài đặt</Button></div>
      </form>
    </details>
  );
}
