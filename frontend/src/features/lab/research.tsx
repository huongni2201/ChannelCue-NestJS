import { ConfirmButton } from "@/shared/ui/action-button";
import { MiniMarkdown } from "@/shared/ui/mini-markdown";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import type { PostContent } from "@shared/post-content";
import { JobBadge } from "./job-status";

export interface Research extends Partial<PostContent> { id: string; topic: string; status: string; at?: string; step?: string; error?: string; report?: string; sources?: { url: string; title: string }[]; post?: string; provider?: string; writeProvider?: string; warning?: string }

const read = (signal: AbortSignal) => get<Research[]>("/api/research", signal);
export function useResearch() {
  return useRemote(read, rows => rows?.some(r => r.status === "running") ? 5000 : undefined);
}

export function ResearchDetails({ row: r, reload }: { row: Research; reload: () => Promise<void> }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Nghiên cứu{r.provider && ` · ${r.provider}`}</span>
        <JobBadge status={r.status} />
        {r.status !== "running" && <ConfirmButton size="sm" variant="ghost" onConfirm={async () => { await api("DELETE", `/api/research/${r.id}`); await reload(); }} />}
      </div>
      {r.step && <div role="status">{r.step}</div>}
      {r.error && <div role="alert" className="text-destructive">{r.error}</div>}
      {r.report && (
        <details open={!r.post}>
          <summary className="cursor-pointer text-muted-foreground">Báo cáo nghiên cứu</summary>
          <MiniMarkdown text={r.report} />
          {r.sources?.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer" className="block text-primary">{s.title}</a>)}
        </details>
      )}
    </>
  );
}
