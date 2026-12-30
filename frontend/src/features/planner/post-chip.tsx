import { useApp } from "@/dashboard/app-context";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import { CHANNEL_LABELS } from "@shared/post-content";
import { Picture } from "./picture";
import { hhmm, normTarget, targetName, type Post } from "./post-model";

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-muted text-muted-foreground", review: "outline outline-2 -outline-offset-2 outline-dashed outline-warning",
  published: "bg-primary-soft text-success", partial: "bg-warning-soft text-warning", failed: "bg-destructive-soft text-destructive", publishing: "outline outline-2 -outline-offset-2 outline-dashed outline-primary/40",
};

/** One scheduled post/comment as a compact chip: stacked target avatars, time, first words. */
export function PostChip({ post: p, onOpen }: { post: Post; onOpen: (id: string) => void }) {
  const { state } = useApp();
  const accounts = state?.accounts ?? [];
  const targets = p.targets.map(normTarget);
  const text = p.content || p.link || (p.media.length ? `${p.media.length} tệp` : "");
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}
      title={`${[...targets.map((t) => targetName(t, accounts)), ...(p.manual ?? []).map((m) => CHANNEL_LABELS[m.channel])].join(", ")}\n${text}`}
      className={cn("flex w-full min-w-0 items-center gap-1.5 rounded-lg bg-primary-soft px-1.5 py-1 text-left text-xs hover:brightness-95", p.kind === "comment" && "shadow-[inset_3px_0_0_#f0a800]", STATUS_STYLE[p.status])}
    >
      <span className="flex flex-none">{targets.slice(0, 3).map((t, i) => <Picture key={i} src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round className={cn("size-[22px] text-[10px]", i && "-ml-1.5")} />)}</span>
      <span className="flex-none font-semibold tabular-nums">{p.scheduledAt ? hhmm(new Date(p.scheduledAt)) : ""}</span>
      <span className="min-w-0 flex-1 truncate">{p.kind === "comment" && <Icon name="message" size={12} className="mr-1 inline-block align-[-1px]" />}{text.slice(0, 60)}</span>
      {targets.length > 3 && <span className="flex-none text-[11px] text-muted-foreground">+{targets.length - 3}</span>}
    </button>
  );
}
