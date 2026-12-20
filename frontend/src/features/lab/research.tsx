import { useCallback, useEffect, useState } from "react";
import { ActionButton, ConfirmButton } from "@/shared/ui/action-button";
import { MiniMarkdown } from "@/shared/ui/mini-markdown";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { openComposerOnCalendar } from "@/features/planner/open-composer";
import { JobBadge, time } from "./job-status";
import { CompetitorsSection } from "./competitors";

interface Research { id: string; topic: string; status: string; at?: string; credits?: number; step?: string; error?: string; report?: string; sources?: { url: string; title: string }[]; post?: string }

export function ResearchTab() {

  const [topic, setTopic] = useState("");
  const [goal, setGoal] = useState("");
  const read = useCallback((signal: AbortSignal) => get<Research[]>("/api/research", signal), []);
  const { data: list, error, reload: load } = useRemote(read, rows => rows?.some(r => r.status === "running") ? 5000 : undefined);
  if (!list) return <p role="status">{error ?? "Đang tải…"} {error && <button onClick={load}>Thử lại</button>}</p>;

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2">
        <h3 className="m-0 text-[13px] font-semibold">Nghiên cứu trước khi đăng</h3>
        <p className="m-0 text-muted-foreground">AI trình duyệt nghiên cứu chủ đề, tóm tắt điểm chính, gợi ý góc viết và soạn sẵn một bài theo hồ sơ doanh nghiệp.</p>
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
      <CompetitorsSection />
    </div>
  );
}
