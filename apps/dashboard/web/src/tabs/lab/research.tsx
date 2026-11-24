import { useCallback, useEffect, useState } from "react";
import { ActionButton, ConfirmButton } from "@/components/action-button";
import { MiniMarkdown } from "@/components/mini-markdown";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { openComposerOnCalendar } from "@/lib/composer";
import { JobBadge, time, usePollWhile } from "./job-status";

interface Research { id: string; topic: string; status: string; at?: string; credits?: number; step?: string; error?: string; report?: string; sources?: { url: string; title: string }[]; post?: string }

export function ResearchTab() {
  const [list, setList] = useState<Research[] | null>(null);
  const [topic, setTopic] = useState("");
  const [goal, setGoal] = useState("");
  const load = useCallback(async () => { setList(await api<Research[]>("GET", "/api/research")); }, []);
  useEffect(() => { load().catch((e) => toast(e.message)); }, [load]);
  usePollWhile(!!list?.some((r) => r.status === "running"), () => void load().catch(() => {}));
  if (!list) return null;

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Nghiên cứu trước khi đăng</h3>
        <p className="m-0 text-muted-foreground">Tìm 6 nguồn trên mạng, đọc 3 nguồn tốt nhất, AI tóm tắt kèm trích nguồn, gợi ý góc viết và viết sẵn một bài theo hồ sơ doanh nghiệp. Khoảng 25 credit + phần AI viết.</p>
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Chủ đề, ví dụ: xu hướng quà tặng 20/11 năm nay" />
        <Input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Mục tiêu bài (không bắt buộc), ví dụ: bán combo bánh + hoa" />
        <div><ActionButton variant="default" size="sm" onAction={async () => { await api("POST", "/api/research", { topic, goal }); setTopic(""); toast("Đang nghiên cứu, khoảng 1 phút"); await load(); }}>Nghiên cứu</ActionButton></div>
      </Card>
      {list.map((r) => (
        <Card key={r.id} className="grid gap-2">
          <div><strong>{r.topic}</strong> <JobBadge status={r.status} /> <span className="text-muted-foreground">{time(r.at)} · {r.credits || 0} credit</span></div>
          {r.step && <div className="text-muted-foreground">{r.step}</div>}
          {r.error && <div className="text-destructive">{r.error}</div>}
          {r.report && <MiniMarkdown text={r.report} />}
          {!!r.sources?.length && (
            <details><summary className="cursor-pointer text-muted-foreground">Nguồn ({r.sources.length})</summary>
              <ol className="ml-5 list-decimal">{r.sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noreferrer" className="text-primary">{s.title}</a></li>)}</ol>
            </details>
          )}
          <div className="flex gap-1.5">
            {r.post && <ActionButton variant="default" size="sm" onAction={async () => openComposerOnCalendar({ content: r.post })}>Đưa bài vào lịch đăng</ActionButton>}
            <ConfirmButton size="sm" variant="ghost" onConfirm={async () => { await api("DELETE", `/api/research/${r.id}`); await load(); }} />
          </div>
        </Card>
      ))}
      {!list.length && <div className="py-6 text-center text-muted-foreground">Chưa có nghiên cứu nào.</div>}
    </div>
  );
}
