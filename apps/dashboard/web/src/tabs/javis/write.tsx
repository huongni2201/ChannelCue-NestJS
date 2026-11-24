import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { openComposerOnCalendar, urlsToMedia } from "@/lib/composer";
import { createStore } from "@/lib/store";
import { attempt, time, useBrain, type WriteRecord } from "./brain-data";
import { selectedSkill } from "./skills";

// Kept in stores so picked images and the reference image survive switching tabs.
const pickedImages = createStore<string[]>([]);
const referenceImage = createStore("");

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
        <h3 className="m-0 text-[13.5px] font-semibold">Viết content</h3>
        <Select value={skillId} onChange={(e) => selectedSkill.set(e.target.value)}>{brain.skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Chủ đề, ví dụ: Ra mắt khoá học dựng video AI cho người mới" />
        <Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Yêu cầu thêm (không bắt buộc)" />
        <div><Button variant="default" size="sm" disabled={busy} onClick={write}>✦ Viết bằng AI</Button></div>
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
      <div className="text-muted-foreground">{w.skill} · {time(w.at)} · {w.credits} credit</div>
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
interface Catalog { image: { id: string; credits?: number }[]; video: { id: string; options: { duration: number; credits: number }[] }[] }
interface Job { id: string; kind: "image" | "video"; status: string; model?: string; createdAt?: string; url?: string; error?: string; prompt: string; mediaId?: string }
const ASPECTS = ["1:1", "9:16", "16:9", "4:5"];
let catalogPromise: Promise<Catalog> | null = null;
const loadCatalog = () => (catalogPromise ??= api<Catalog>("GET", "/api/studio/catalog").catch(() => ({ image: [], video: [] })));
const POLL_MS = 8000;
const readDataUrl = (f: File) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(f); });

function Studio() {
  const ref = referenceImage.use();
  const picked = pickedImages.use();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [kind, setKind] = useState<"image" | "video">("image");
  const [model, setModel] = useState("");
  const [aspect, setAspect] = useState("1:1");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);

  const loadJobs = useCallback(async () => { setJobs(await api<Job[]>("GET", "/api/studio")); }, []);
  useEffect(() => { void loadCatalog().then(setCatalog); loadJobs().catch((e) => toast(e.message)); }, [loadJobs]);
  useEffect(() => {
    if (!jobs.some((j) => j.status === "running")) return;
    const t = setTimeout(() => loadJobs().catch(() => {}), POLL_MS);
    return () => clearTimeout(t);
  }, [jobs, loadJobs]);

  if (!catalog) return null;
  const models = (kind === "video"
    ? catalog.video.flatMap((v) => v.options.map((o) => ({ value: `${v.id}|${o.duration}`, label: `${v.id} · ${o.duration}s · ${o.credits} credit`, credits: o.credits })))
    : catalog.image.map((m) => ({ value: m.id, label: `${m.id}${m.credits != null ? ` · ${m.credits} credit` : ""}`, credits: m.credits ?? 999 }))
  ).sort((a, b) => a.credits - b.credits);
  const modelValue = models.some((m) => m.value === model) ? model : models[0]?.value ?? "";

  const changeKind = (k: "image" | "video") => { setKind(k); setAspect(k === "video" ? "9:16" : "1:1"); setModel(""); };
  const create = async () => {
    const [id, duration] = modelValue.split("|");
    setBusy(true);
    const ok = await attempt(() => api("POST", "/api/studio", { kind, model: id, duration: duration ? Number(duration) : undefined, aspect_ratio: aspect, prompt, img_url: ref.trim() || undefined }));
    setBusy(false);
    if (!ok) return;
    setPrompt(""); referenceImage.set(""); toast("Đang tạo — kết quả hiện bên dưới");
    await loadJobs();
  };
  const upload = async (file?: File) => {
    if (!file) return;
    if (file.size > 20e6) return toast("Ảnh quá 20MB");
    toast("Đang tải ảnh lên…");
    try { referenceImage.set((await api<{ url: string }>("POST", "/api/studio/upload", { dataUrl: await readDataUrl(file) })).url); toast("Đã tải ảnh mẫu"); } catch (e) { toast((e as Error).message); }
  };
  const useAsReference = async (mediaId: string) => {
    toast("Đang chuẩn bị ảnh mẫu…");
    if (await attempt(async () => referenceImage.set((await api<{ url: string }>("POST", "/api/studio/upload", { mediaId })).url))) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast("Đã đặt ảnh mẫu — chọn Ảnh hoặc Video rồi bấm Tạo");
    }
  };
  const togglePick = (url: string) => pickedImages.set((p) => (p.includes(url) ? p.filter((x) => x !== url) : [...p, url]));

  return (
    <>
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Tạo ảnh / video AI</h3>
        <div className="flex flex-wrap gap-2">
          <Select className="w-auto" value={kind} onChange={(e) => changeKind(e.target.value as "image" | "video")}><option value="image">Ảnh</option><option value="video">Video</option></Select>
          <Select className="w-auto min-w-0 flex-1" value={modelValue} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
          <Select className="w-auto" value={aspect} onChange={(e) => setAspect(e.target.value)}>{ASPECTS.map((r) => <option key={r}>{r}</option>)}</Select>
        </div>
        <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Mô tả, ví dụ: cốc cà phê sữa đá trên bàn gỗ, ánh nắng sáng, ảnh sản phẩm" />
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${buttonVariants({ size: "sm" })} cursor-pointer`}>⬆ Tải ảnh mẫu lên<input type="file" accept="image/*" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <Input className="min-w-0 flex-1" value={ref} onChange={(e) => referenceImage.set(e.target.value)} placeholder="hoặc dán link ảnh mẫu (không bắt buộc)" />
          {ref && <><img src={ref} alt="" className="size-10 rounded object-cover" /><Button size="sm" variant="ghost" onClick={() => referenceImage.set("")}>Bỏ ảnh mẫu</Button></>}
        </div>
        <div className="text-[13px] text-muted-foreground">{kind === "video" ? "Có ảnh mẫu = video chuyển động từ ảnh đó." : "Có ảnh mẫu = AI sửa/biến tấu từ ảnh đó."}</div>
        <div className="flex items-center gap-2"><Button variant="default" size="sm" disabled={busy} onClick={create}>✦ Tạo</Button><span className="text-muted-foreground">Trừ credit RevidAPI theo giá ghi cạnh model.</span></div>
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
                  <Button size="sm" onClick={() => useAsReference(j.mediaId ?? "")}>Dùng làm ảnh mẫu</Button>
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
