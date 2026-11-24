import { useCallback, useEffect, useState } from "react";
import { ActionButton, ConfirmButton } from "@/components/action-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { openComposerOnCalendar, urlsToMedia } from "@/lib/composer";
import { JobBadge, time, usePollWhile } from "./job-status";
import { useArmed } from "@/components/action-button";

interface Remake { topic?: string; hook?: string; caption?: string; shots: { duration: number; text: string; prompt: string }[] }
interface LabVideo {
  id: string; source: string; status: string; at?: string; credits?: number; step?: string; error?: string;
  meta?: { shots?: number; duration?: number }; remake?: Remake; render?: { status?: string; step?: string; error?: string; url?: string };
}
const CREDITS_PER_SHOT = 23;
const readDataUrl = (f: File) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(f); });

export function VideoLabTab() {
  const [list, setList] = useState<LabVideo[] | null>(null);
  const [reaMissing, setReaMissing] = useState(false);
  const [url, setUrl] = useState("");
  const [topics, setTopics] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const [videos, status] = await Promise.all([api<LabVideo[]>("GET", "/api/lab/videos"), api<{ reaVideo?: boolean }>("GET", "/api/lab/status").catch(() => ({} as { reaVideo?: boolean }))]);
    setList(videos); setReaMissing(status.reaVideo === false);
  }, []);
  useEffect(() => { load().catch((e) => toast(e.message)); }, [load]);
  usePollWhile(!!list?.some((v) => v.status === "running" || v.render?.status === "running"), () => void load().catch(() => {}));

  const upload = async (file?: File) => {
    if (!file) return;
    if (file.size > 45e6) return toast("Video quá 45MB, cắt ngắn rồi thử lại");
    toast("Đang tải video lên…");
    try { await api("POST", "/api/lab/videos", { dataUrl: await readDataUrl(file), name: file.name }); await load(); } catch (e) { toast((e as Error).message); }
  };
  if (!list) return null;

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Phân tích video mẫu</h3>
        <p className="m-0 text-muted-foreground">Dán link TikTok/YouTube/Facebook hoặc chọn tệp. Máy bạn tự cắt cảnh, đọc chữ, đo nhịp, tách hook (bằng rea-video, 0 credit; tải từ link 5 credit). Sau đó AI viết kịch bản làm lại cho sản phẩm của bạn.</p>
        {reaMissing && <div className="text-destructive">ChannelCue chưa tìm thấy bộ phân tích rea-video trên máy.</div>}
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-0 flex-1" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.tiktok.com/@.../video/..." />
          <ActionButton variant="default" size="sm" onAction={async () => { await api("POST", "/api/lab/videos", { url }); setUrl(""); await load(); }}>Phân tích</ActionButton>
          <label className={`${buttonVariants({ variant: "ghost", size: "sm" })} cursor-pointer`}>hoặc chọn tệp<input type="file" accept="video/*" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </div>
      </Card>
      {list.map((v) => <VideoCard key={v.id} v={v} topic={topics[v.id] ?? v.remake?.topic ?? ""} setTopic={(t) => setTopics({ ...topics, [v.id]: t })} reload={load} />)}
      {!list.length && <div className="py-6 text-center text-muted-foreground">Chưa có video nào.</div>}
    </div>
  );
}

function VideoCard({ v, topic, setTopic, reload }: { v: LabVideo; topic: string; setTopic: (t: string) => void; reload: () => Promise<void> }) {
  const [renderArmed, setRenderArmed] = useArmed(); // dựng video tiêu credit: cần xác nhận
  const shots = v.remake?.shots.length ?? 0;
  return (
    <Card className="grid gap-2">
      <div><strong className="break-all">{v.source}</strong> <JobBadge status={v.status} /> <span className="text-muted-foreground">{time(v.at)} · {v.credits || 0} credit{v.meta?.shots ? ` · ${v.meta.shots} cảnh` : ""}{v.meta?.duration ? ` · ${Math.round(v.meta.duration)}s` : ""}</span></div>
      {v.step && <div className="text-muted-foreground">{v.step}</div>}
      {v.error && <div className="text-destructive">{v.error}</div>}
      {v.status === "done" && (
        <>
          <div className="flex gap-1.5">
            <a className={buttonVariants({ size: "sm" })} href={`/lab/${v.id}/report.html`} target="_blank" rel="noreferrer">Mở báo cáo phân tích</a>
            <a className={buttonVariants({ variant: "ghost", size: "sm" })} href={`/lab/${v.id}/VIDEO.md`} target="_blank" rel="noreferrer">VIDEO.md</a>
          </div>
          <img src={`/lab/${v.id}/storyboard.jpg`} alt="" className="max-w-full rounded-lg" onError={(e) => e.currentTarget.remove()} />
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Làm lại cho sản phẩm/chủ đề nào?" />
            <ActionButton variant="default" size="sm" onAction={async () => { await api("POST", `/api/lab/videos/${v.id}/remake`, { topic }); toast("Đã có kịch bản"); await reload(); }}>AI viết kịch bản làm lại</ActionButton>
          </div>
        </>
      )}
      {v.remake && (
        <>
          <div className="whitespace-pre-wrap break-words rounded-lg bg-muted p-2.5">
            <b>Hook:</b> {v.remake.hook}{"\n"}
            {v.remake.shots.map((s, i) => <span key={i}><b>Cảnh {i + 1} ({s.duration}s):</b> {s.text}{"\n  "}<span className="text-muted-foreground">{s.prompt}</span>{"\n"}</span>)}
            {"\n"}<b>Caption:</b> {v.remake.caption}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" onClick={() => openComposerOnCalendar({ content: v.remake?.caption ?? "" })}>Đăng caption (không video)</Button>
            {v.render?.status === "running" ? <span className="text-muted-foreground">{v.render.step || "Đang dựng…"}</span>
              : <ActionButton variant="default" size="sm" onAction={async () => {
                  if (!renderArmed) return setRenderArmed(true);
                  await api("POST", `/api/lab/videos/${v.id}/render`, { confirm: true });
                  toast("Đang dựng, vài phút mỗi cảnh"); setRenderArmed(false); await reload();
                }}>{renderArmed ? `Xác nhận tiêu ~${shots * CREDITS_PER_SHOT} credit cho ${shots} cảnh` : `Dựng video AI (~${shots * CREDITS_PER_SHOT} credit)`}</ActionButton>}
          </div>
        </>
      )}
      {v.render?.error && <div className="text-destructive">Dựng lỗi: {v.render.error}</div>}
      {v.render?.url && (
        <>
          <video src={v.render.url} controls className="block max-w-[260px] rounded-lg" />
          <div><ActionButton variant="default" size="sm" onAction={async () => openComposerOnCalendar({ content: v.remake?.caption ?? "", media: await urlsToMedia([v.render!.url!]) })}>Đưa video vào lịch đăng</ActionButton></div>
        </>
      )}
      <div><ConfirmButton size="sm" variant="ghost" onConfirm={async () => { await api("DELETE", `/api/lab/videos/${v.id}`); await reload(); }} /></div>
    </Card>
  );
}
