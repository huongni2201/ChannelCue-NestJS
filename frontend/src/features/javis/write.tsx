import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { useApp } from "@/dashboard/app-context";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { openComposerOnCalendar, urlsToMedia } from "@/features/planner/open-composer";
import { createStore } from "@/shared/lib/store";
import { attempt, time, useBrain, type WriteRecord } from "./brain-data";
import { selectedSkill } from "./skills";

// Kept in a store so picked images survive switching tabs.
const pickedImages = createStore<string[]>([]);

export function WriteTab() {
  const { brain, reload } = useBrain();
  const chosen = selectedSkill.use();
  const picked = pickedImages.use();
  const [topic, setTopic] = useState("");
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  if (!brain) return null;

  const skillId = chosen || brain.skills[0]?.id || "";
  const write = async () => {
    setBusy(true);
    toast("Đang viết…");
    if (await attempt(() => api("POST", "/api/write", { skillId, topic, extra }))) { await reload(); toast("Đã viết xong"); }
    setBusy(false);
  };
  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13px] font-semibold">Viết content</h3>
        <Select value={skillId} onChange={(e) => selectedSkill.set(e.target.value)}>{brain.skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Chủ đề, ví dụ: Ra mắt khoá học dựng video AI cho người mới" />
        <Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Yêu cầu thêm (không bắt buộc)" />
        <div><Button variant="default" size="sm" disabled={busy} onClick={write}><Icon name="sparkle" size={14} />Viết bằng AI</Button></div>
      </Card>
      <Studio />
      <div className="grid gap-3">
        {brain.writes.map((w, i) => <WriteCard key={i} w={w} pickedCount={picked.length} />)}
        {!brain.writes.length && <div className="py-6 text-center text-muted-foreground">Chưa viết bài nào.</div>}
      </div>
    </div>
  );
}

function WriteCard({ w, pickedCount }: { w: WriteRecord; pickedCount: number }) {
  return (
    <Card className="grid gap-1.5">
      <div className="text-muted-foreground">{w.skill} · {time(w.at)} · {PROVIDER_NAME[w.provider ?? ""] ?? "AI"}</div>
      <strong>{w.topic}</strong>
      <div className="max-h-60 overflow-auto whitespace-pre-wrap break-words">{w.text}</div>
      <div className="flex gap-1.5">
        <Button size="sm" onClick={async () => { await attempt(() => navigator.clipboard.writeText(w.text)); toast("Đã chép"); }}>Chép</Button>
        <Button size="sm" onClick={async () => { try { openComposerOnCalendar({ content: w.text, media: await urlsToMedia(pickedImages.get()) }); } catch (e) { toast((e as Error).message); } }}>Đăng bài{pickedCount ? ` kèm ${pickedCount} ảnh` : ""}</Button>
      </div>
    </Card>
  );
}

/* ------------------------------- AI image / video studio ------------------------------- */
interface Job { id: string; kind: "image" | "video"; status: string; model?: string; createdAt?: string; url?: string; error?: string; prompt: string; mediaId?: string }
const ASPECTS = ["1:1", "9:16", "16:9", "4:5"];
const POLL_MS = 8000;
const PROVIDER_NAME: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", muse: "Muse (Meta)", agy: "Antigravity (agy)" };

function Studio() {
  const picked = pickedImages.use();
  const { state } = useApp();
  const readJobs = useCallback((signal: AbortSignal) => get<Job[]>("/api/studio", signal), []);
  const { data: jobs = [], error, reload: loadJobs } = useRemote(readJobs, jobs => jobs?.some(j => j.status === "running") ? POLL_MS : undefined);
  const [kind, setKind] = useState<"image" | "video">("image");
  const media = state?.settings?.aiUse?.media?.provider;
  const provider = (kind === "video"
    ? (state?.settings?.aiUse?.video?.provider ?? (media === "agy" ? undefined : media))
    : media) ?? state?.settings?.aiProvider ?? "";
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
        <h3 className="m-0 text-[13px] font-semibold">Tạo ảnh / video AI</h3>
        <div className="flex flex-wrap gap-2">
          <Select className="w-auto" value={kind} onChange={(e) => changeKind(e.target.value as "image" | "video")}><option value="image">Ảnh</option><option value="video">Video</option></Select>
          <div className="flex min-w-0 flex-1 items-center text-muted-foreground">Dùng {PROVIDER_NAME[provider] ?? "trình duyệt AI"}{provider === "agy" ? " trên máy" : " qua trình duyệt"} — đổi ở Cài đặt › Hệ thống</div>
          <Select className="w-auto" value={aspect} onChange={(e) => setAspect(e.target.value)}>{ASPECTS.map((r) => <option key={r}>{r}</option>)}</Select>
        </div>
        <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Mô tả, ví dụ: cốc cà phê sữa đá trên bàn gỗ, ánh nắng sáng, ảnh sản phẩm" />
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
              {j.status !== "running" && <Button size="sm" variant="ghost" onClick={async () => { if (await attempt(() => api("DELETE", `/api/studio/${j.id}`))) await loadJobs(); }}>Xoá</Button>}
            </div>
          </Card>
        ))}
        {!jobs.length && <div className="py-6 text-center text-muted-foreground md:col-span-2">Chưa tạo gì.</div>}
      </div>
    </>
  );
}
