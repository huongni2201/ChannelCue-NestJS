import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea, Checkbox } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const TOOL_LABEL: Record<string, string> = {
  list_channels: "Xem kênh đăng", get_balance: "Kiểm tra credit", list_models: "Xem model AI",
  generate_image: "Tạo ảnh", generate_video: "Tạo video", create_post: "Đăng bài", check_posts: "Kiểm tra bài đăng",
  read_group: "Đọc nhóm", engage: "Tương tác", create_campaign: "Tạo chiến dịch", list_campaigns: "Xem chiến dịch",
};
const RUN_LABEL: Record<string, string> = { running: "Đang làm", done: "Xong", failed: "Lỗi", stopped: "Đã dừng" };
const RUN_PILL: Record<string, string> = { running: "bg-warning-soft text-warning", done: "bg-primary-soft text-success", failed: "bg-destructive-soft text-destructive", stopped: "bg-muted text-muted-foreground" };
const LIMITS = [["creditsPerDay", "Credit mỗi ngày"], ["postsPerDay", "Bài đăng mỗi ngày"], ["commentsPerDay", "Bình luận mỗi ngày"], ["imagesPerDay", "Ảnh mỗi ngày"], ["videosPerDay", "Video mỗi ngày"]] as const;
const EXAMPLES = [
  "Kiểm tra số dư và liệt kê các kênh tôi có thể đăng",
  "Tạo 1 ảnh quảng cáo cho RevidAPI rồi đăng lên trang cá nhân kèm caption hấp dẫn",
  "Làm 1 video 5 giây dọc giới thiệu RevidAPI và đăng vào nhóm phù hợp nhất",
];
const POLL_MS = 3000;

type Limits = Record<(typeof LIMITS)[number][0], number>;
interface AgentStatus {
  enabled: boolean; requireApproval: boolean; model: string; effectiveModel?: string; limits: Limits; brief: string;
  usage: { credits: number; posts: number; comments: number; images: number; videos: number };
  balance?: number; balanceError?: string; hasKey: boolean; keySource?: string;
}
interface Step { type?: string; status?: string; tool?: string; thought?: string; result?: any; error?: string; text?: string }
interface Run { id: string; goal: string; status: string; createdAt: string; taskId?: string; credits?: number; steps: Step[]; error?: string }
interface Task { id: string; goal: string; everyMin: number; lastRunAt?: string }
interface Model { id: string; name?: string; free?: boolean; creditsTurn?: number; unknown?: boolean }

const errMsg = (e: unknown) => toast((e as Error).message);

export function AgentTab() {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [goal, setGoal] = useState("");

  const loadStatus = useCallback(async () => { setStatus(await api<AgentStatus>("GET", "/api/agent")); }, []);
  const loadRuns = useCallback(async () => { setRuns(await api<Run[]>("GET", "/api/agent/runs")); }, []);
  const loadTasks = useCallback(async () => { setTasks(await api<Task[]>("GET", "/api/agent/tasks")); }, []);

  useEffect(() => {
    loadStatus().catch(errMsg); loadRuns().catch(errMsg); loadTasks().catch(errMsg);
    api<{ modelList?: Model[] }>("GET", "/api/revidapi")
      .then((r) => setModels((r.modelList ?? []).filter((m) => m.id !== "codex-auto-review")))
      .catch(() => {}); // model catalog is optional
  }, [loadStatus, loadRuns, loadTasks]);

  // Refresh while a run is going; stops on unmount.
  useEffect(() => {
    if (!runs?.some((r) => r.status === "running")) return;
    const t = setTimeout(() => { loadRuns().catch(() => {}); loadStatus().catch(() => {}); }, POLL_MS);
    return () => clearTimeout(t);
  }, [runs, loadRuns, loadStatus]);

  const patch = async (body: object, done?: string) => {
    try { await api("PATCH", "/api/agent", body); if (done) toast(done); await loadStatus(); } catch (e) { errMsg(e); }
  };
  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api("POST", "/api/agent/runs", { goal }); setGoal(""); toast("Trợ lý bắt đầu làm"); await loadRuns(); } catch (err) { errMsg(err); }
  };
  const runAction = async (fn: () => Promise<unknown>) => { try { await fn(); await loadRuns(); } catch (e) { errMsg(e); } };

  if (!status) return null;
  return (
    <div className="grid gap-3.5">
      <div className="grid gap-1.5">
        <Checkbox checked={status.enabled} onChange={(e) => { void patch({ enabled: e.target.checked }).then(() => loadRuns()); }}><b>{status.enabled ? "Trợ lý đang bật" : "Trợ lý đang tắt"}</b></Checkbox>
        <Checkbox checked={status.requireApproval} onChange={(e) => patch({ requireApproval: e.target.checked }, e.target.checked ? "Bài của trợ lý sẽ chờ duyệt trong Lịch" : "Trợ lý tự đăng không cần duyệt")}>Bài do trợ lý soạn phải chờ tôi duyệt</Checkbox>
        <div>Số dư <b>{status.balance ?? "?"}</b> credit{status.balanceError && <span className="text-destructive"> {status.balanceError}</span>}</div>
        <UsageLine status={status} />
      </div>
      {!status.hasKey && <Card className="border-warning bg-warning-soft">Chưa có RevidAPI key. Nhập ở phần Cài đặt trợ lý bên dưới.</Card>}

      <form onSubmit={give} className="grid gap-2.5 rounded-xl border bg-card p-4 shadow-sm">
        <Textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Giao việc cho trợ lý, ví dụ: tạo video 5 giây giới thiệu sản phẩm rồi đăng vào nhóm phù hợp" />
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => <button key={ex} type="button" onClick={() => setGoal(ex)} className="rounded-lg bg-primary-soft px-2.5 py-1 text-left text-xs">{ex}</button>)}
        </div>
        <div className="flex items-center gap-3"><span className="text-muted-foreground">Trợ lý tự quyết và tự làm, trong giới hạn bên dưới.</span><Button type="submit" variant="default" className="ml-auto">Giao việc</Button></div>
      </form>

      <div className="grid gap-3">
        {runs?.length === 0 && <div className="py-6 text-center text-muted-foreground">Chưa giao việc nào. Gõ việc cần làm ở trên.</div>}
        {runs?.map((r) => <RunCard key={r.id} run={r} onStop={() => runAction(() => api("POST", `/api/agent/runs/${r.id}/stop`))} onDelete={() => runAction(() => api("DELETE", `/api/agent/runs/${r.id}`))} />)}
      </div>

      <TasksCard tasks={tasks} reload={loadTasks} />
      <SettingsCard status={status} models={models} onSave={(body) => patch(body, "Đã lưu")} />
    </div>
  );
}

function UsageLine({ status: s }: { status: AgentStatus }) {
  const u = s.usage, l = s.limits;
  return <div>Hôm nay: {Math.round(u.credits)}/{l.creditsPerDay} credit, {u.posts}/{l.postsPerDay} bài, {u.comments}/{l.commentsPerDay} bình luận, {u.images}/{l.imagesPerDay} ảnh, {u.videos}/{l.videosPerDay} video</div>;
}

function Media({ result }: { result: any }) {
  const url = result?.url;
  if (typeof url !== "string" || !/^\/media\//.test(url)) return null;
  return /\.mp4$/.test(url) ? <video src={url} controls muted className="mt-1.5 max-h-60 max-w-full rounded-lg" /> : <img src={url} alt="" className="mt-1.5 max-h-60 max-w-full rounded-lg" />;
}

function StepView({ step: s }: { step: Step }) {
  if (s.type === "final") return <div className="rounded-lg bg-primary-soft p-2.5"><b>Báo cáo</b><p className="m-0 whitespace-pre-wrap">{s.text}</p></div>;
  if (s.type === "error") return <div className="rounded-lg bg-destructive-soft p-2.5"><b>Lỗi định dạng</b> <span className="text-muted-foreground">{s.error}</span></div>;
  return (
    <div className={cn("rounded-lg bg-muted p-2.5", s.status === "failed" && "bg-destructive-soft")}>
      <div className="flex gap-2"><b>{TOOL_LABEL[s.tool ?? ""] || s.tool}</b><span className="text-muted-foreground">{s.status === "running" ? "đang chạy…" : s.status === "failed" ? "lỗi" : ""}</span></div>
      {s.thought && <div className="text-muted-foreground">{s.thought}</div>}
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
        <div><strong>{r.goal}</strong><div className="text-muted-foreground">{new Date(r.createdAt).toLocaleString("vi-VN")}{r.taskId ? " · việc định kỳ" : ""} · {Math.round(r.credits || 0)} credit</div></div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", RUN_PILL[r.status])}>{RUN_LABEL[r.status] || r.status}</span>
        {r.status === "running" ? <Button size="sm" onClick={onStop}>Dừng</Button> : <Button size="sm" variant="ghost" onClick={onDelete}>Xoá</Button>}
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
    <details className="rounded-xl border bg-card p-4 shadow-sm">
      <summary className="cursor-pointer font-medium">Việc định kỳ</summary>
      <div className="mt-3 grid gap-2">
        {tasks.map((t) => (
          <div key={t.id} className="flex items-center gap-3">
            <span>{t.goal}</span>
            <span className="text-muted-foreground">mỗi {t.everyMin >= 60 ? `${t.everyMin / 60} giờ` : `${t.everyMin} phút`}{t.lastRunAt ? `, lần cuối ${new Date(t.lastRunAt).toLocaleString("vi-VN")}` : ""}</span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => remove(t.id)}>Xoá</Button>
          </div>
        ))}
        {!tasks.length && <div className="text-muted-foreground">Chưa có việc định kỳ.</div>}
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <Input className="min-w-0 flex-1" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Ví dụ: mỗi ngày đăng 1 bài kèm ảnh về RevidAPI lên trang cá nhân" />
          <Select className="w-auto" value={every} onChange={(e) => setEvery(e.target.value)}><option value="360">6 giờ</option><option value="720">12 giờ</option><option value="1440">mỗi ngày</option></Select>
          <Button size="sm">Thêm</Button>
        </form>
      </div>
    </details>
  );
}

function SettingsCard({ status: s, models, onSave }: { status: AgentStatus; models: Model[]; onSave: (body: object) => Promise<void> }) {
  const [limits, setLimits] = useState<Limits>(s.limits);
  const [model, setModel] = useState(s.model);
  const [brief, setBrief] = useState(s.brief);
  const [key, setKey] = useState("");

  // Catalog from the API; a saved model that fell out of it stays selectable.
  const list: Model[] = models.length ? [...models] : [{ id: "", name: "(chưa đọc được danh mục model)" }];
  if (s.model && !list.some((m) => m.id === s.model)) list.unshift({ id: s.model, name: s.model, unknown: true });
  const label = (m: Model) => m.unknown ? `${m.id} (không còn trong danh mục)` : m.free ? `${m.name || m.id} — miễn phí` : `${m.name || m.id} — ~${m.creditsTurn ?? "?"} credit/lượt`;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ model, brief, limits, ...(key.trim() && { revidapiKey: key.trim() }) });
    setKey("");
  };
  const lab = "grid gap-1 text-[13px] text-muted-foreground";
  return (
    <details className="rounded-xl border bg-card p-4 shadow-sm">
      <summary className="cursor-pointer font-medium">Cài đặt trợ lý</summary>
      <form onSubmit={save} className="mt-3 grid gap-3 md:grid-cols-2">
        {LIMITS.map(([k, t]) => <label key={k} className={lab}>{t}<Input type="number" min={0} value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: Number(e.target.value) })} /></label>)}
        <label className={lab}>Model AI <span>giá đọc live{s.effectiveModel && !s.model ? ` · đang tự chọn: ${s.effectiveModel}` : ""}</span>
          <Select value={model} onChange={(e) => setModel(e.target.value)}><option value="">Tự chọn model rẻ nhất còn sống</option>{list.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}</Select>
        </label>
        <label className={lab}>RevidAPI key <span>{s.keySource ? `đang dùng từ ${s.keySource}` : ""}</span><Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="để trống nếu không đổi" autoComplete="off" /></label>
        <label className={cn(lab, "md:col-span-2")}>Thông tin thương hiệu, sản phẩm, giọng văn<Textarea rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} /></label>
        <div className="md:col-span-2"><Button type="submit" variant="default" size="sm">Lưu cài đặt</Button></div>
      </form>
    </details>
  );
}
