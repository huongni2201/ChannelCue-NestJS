import { taskProvider } from "@shared/ai-video-provider";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Checkbox, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { useApp } from "@/dashboard/app-context";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { openComposerOnCalendar, urlsToMedia } from "@/features/planner/open-composer";
import { createStore } from "@/shared/lib/store";
import { ResearchDetails, useResearch, type Research } from "@/features/lab/research";
import { attempt, time, useBrain, type WriteRecord } from "./brain-data";
import { ConfirmButton } from "@/shared/ui/action-button";
import { LoadFailed } from "@/shared/ui/load-failed";

// Kept in a store so picked images survive switching tabs.
const pickedImages = createStore<string[]>([]);

export function WriteTab() {
  const { brain, reload, error: brainError } = useBrain();
  const reloadBrain = reload;
  const [research, setResearch] = useState(false);
  const reports = useResearch();
  const picked = pickedImages.use();
  const [topic, setTopic] = useState("");
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  if (!brain) return brainError ? <LoadFailed error={brainError} retry={reloadBrain} /> : null;

  const history: (WriteRecord | Research)[] = [...brain.writes, ...(reports.data ?? [])];
  history.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const write = async () => {
    if (busy || !topic.trim()) return;
    setBusy(true);
    try {
      if (research) {
        if (await attempt(() => api("POST", "/api/research", { topic, goal: extra }))) {
          toast("Đang nghiên cứu trước khi viết");
          await reports.reload();
        }
      } else if (await attempt(() => api("POST", "/api/write", { topic, extra }))) {
        await reload();
        toast("Đã viết xong");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Viết bài bằng AI</h3>
        <Textarea aria-label="Chủ đề bài viết" rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Chủ đề, ví dụ: Ra mắt khoá học dựng video AI cho người mới" />
        <Input aria-label="Yêu cầu thêm" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Yêu cầu thêm (không bắt buộc)" />
        <div className="flex flex-wrap items-center gap-3">
          <Checkbox checked={research} disabled={busy} onChange={e => setResearch(e.target.checked)}>Nghiên cứu trước khi viết</Checkbox>
          <Button variant="default" size="sm" disabled={busy || !topic.trim()} onClick={write}>
            <Icon name="sparkle" size={14} />{research ? "Nghiên cứu và viết" : "Viết bằng AI"}
          </Button>
        </div>
        {research && <p className="text-xs text-muted-foreground">AI sẽ nghiên cứu chủ đề trước, rồi dùng báo cáo để viết bài. Mỗi bước dùng nhà cung cấp đã chọn trong Cài đặt.</p>}
      </Card>
      <Studio />
      <div className="grid gap-3">
        {reports.error && <div role="alert">{reports.error} <Button onClick={reports.reload}>Tải lại nghiên cứu</Button></div>}
        {history.map((item, i) => "status" in item
          ? <WriteCard key={item.id} w={{ topic: item.topic, at: item.at, text: item.post ?? "", provider: item.writeProvider ?? item.provider }}
              pickedCount={picked.length} report={item} reload={reports.reload} />
          : <WriteCard key={item.at ?? i} w={item} pickedCount={picked.length} />)}
        {!history.length && !reports.loading && !reports.error && <div className="py-6 text-center text-muted-foreground">Chưa viết bài nào.</div>}
      </div>
    </div>
  );
}

function WriteCard({ w, pickedCount, report, reload }: { w: WriteRecord; pickedCount: number; report?: Research; reload?: () => Promise<void> }) {
  return (
    <Card className="grid gap-1.5">
      <div className="text-muted-foreground">{time(w.at)} · {PROVIDER_NAME[w.provider ?? ""] ?? "AI"}</div>
      <strong>{w.topic}</strong>
      {report && reload && <ResearchDetails row={report} reload={reload} />}
      {w.text && <>
      <div className="max-h-60 overflow-auto whitespace-pre-wrap break-words">{w.text}</div>
      <div className="flex gap-1.5">
        <Button size="sm" onClick={async () => { await attempt(() => navigator.clipboard.writeText(w.text)); toast("Đã chép"); }}>Chép</Button>
        <Button size="sm" onClick={async () => { try { openComposerOnCalendar({ content: w.text, media: await urlsToMedia(pickedImages.get()) }); } catch (e) { toast((e as Error).message); } }}>Đăng bài{pickedCount ? ` kèm ${pickedCount} ảnh` : ""}</Button>
      </div>
      </>}
    </Card>
  );
}

/* ------------------------------- AI image / video studio ------------------------------- */
interface Job { id: string; kind: "image" | "video"; status: string; model?: string; createdAt?: string; url?: string; error?: string; prompt: string; mediaId?: string }
const ASPECTS = ["1:1", "9:16", "16:9", "4:5"];
const POLL_MS = 8000;
const PROVIDER_NAME: Record<string, string> = { gemini: "Gemini", muse: "Muse (Meta)", agy: "Antigravity (agy)" };

function Studio() {
  const picked = pickedImages.use();
  const { state } = useApp();
  const readJobs = useCallback((signal: AbortSignal) => get<Job[]>("/api/studio", signal), []);
  const { data: jobs = [], error, reload: loadJobs } = useRemote(readJobs, jobs => jobs?.some(j => j.status === "running") ? POLL_MS : undefined);
  const [kind, setKind] = useState<"image" | "video">("image");
  const provider = taskProvider(state?.settings, kind === "video" ? "video" : "media");
  const [aspect, setAspect] = useState("1:1");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);



  useEffect(() => { if (error) toast(error); }, [error]);
  const changeKind = (k: "image" | "video") => { setKind(k); setAspect(k === "video" ? "9:16" : "1:1"); };
  const create = async () => {
    setBusy(true);
    const ok = await attempt(() => api("POST", "/api/studio", { kind, aspect_ratio: aspect, prompt }));
    setBusy(false);
    if (!ok) return;
    setPrompt(""); toast("Đang tạo — kết quả hiện bên dưới");
    await loadJobs();
  };
  const togglePick = (url: string) => pickedImages.set((p) => (p.includes(url) ? p.filter((x) => x !== url) : [...p, url]));

  return (
    <>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Tạo ảnh / video AI</h3>
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Ảnh hay video" className="w-auto" value={kind} onChange={(e) => changeKind(e.target.value as "image" | "video")}><option value="image">Ảnh</option><option value="video">Video</option></Select>
          <div className="flex min-w-0 flex-1 items-center text-muted-foreground">{provider === "agy" ? "Dùng Antigravity (agy) trên máy" : provider ? `Dùng ${PROVIDER_NAME[provider]} qua trình duyệt — đổi ở Thiết lập › Cài đặt` : "Chưa chọn AI tạo video — chọn ở Thiết lập › Cài đặt"}</div>
          <Select aria-label="Tỷ lệ khung hình" className="w-auto" value={aspect} onChange={(e) => setAspect(e.target.value)}>{ASPECTS.map((r) => <option key={r}>{r}</option>)}</Select>
        </div>
        <Textarea aria-label="Mô tả ảnh hoặc video" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Mô tả, ví dụ: cốc cà phê sữa đá trên bàn gỗ, ánh nắng sáng, ảnh sản phẩm" />
        <div className="flex items-center gap-2"><Button variant="default" size="sm" disabled={busy} onClick={create}><Icon name="sparkle" size={14} />Tạo</Button><span className="text-muted-foreground">{kind === "video" ? "Video có thể mất vài phút và cần gói của nhà cung cấp hỗ trợ tạo video." : "Mỗi lượt mất khoảng 30–90 giây."}</span></div>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        {jobs.map((j) => (
          <Card key={j.id} className="grid gap-1.5">
            <div className="text-muted-foreground">{j.kind === "video" ? "Video" : "Ảnh"} · {j.model} · {time(j.createdAt)}</div>
            {j.status === "done" ? (j.kind === "video" ? <video src={j.url} controls className="w-full" /> : <img src={j.url} alt="" className="w-full rounded-lg" />)
              : j.status === "error" ? <><Badge variant="error">lỗi</Badge><div className="text-muted-foreground">{j.error}</div></> : <Badge>đang tạo…</Badge>}
            <div className="whitespace-pre-wrap break-words">{j.prompt}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {j.status === "done" && <>
                <a className={buttonVariants({ size: "sm" })} href={j.url} download>Tải về</a>
                {j.kind !== "video" && <>
                  <Button size="sm" variant="default" onClick={async () => { try { openComposerOnCalendar({ content: "", media: await urlsToMedia([j.url!]) }); } catch (e) { toast((e as Error).message); } }}>Đăng bài với ảnh này</Button>
                  <label className="flex items-center gap-1 text-[13px]"><input type="checkbox" className="accent-primary" checked={picked.includes(j.url!)} onChange={() => togglePick(j.url!)} /> chọn</label>
                </>}
              </>}
              {j.status !== "running" && <ConfirmButton size="sm" variant="ghost" onConfirm={async () => { if (await attempt(() => api("DELETE", `/api/studio/${j.id}`))) await loadJobs(); }} />}
            </div>
          </Card>
        ))}
        {!jobs.length && <div className="py-6 text-center text-muted-foreground md:col-span-2">Chưa tạo gì.</div>}
      </div>
    </>
  );
}
