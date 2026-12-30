import type { ReactNode } from "react";
import { Badge, type BadgeProps } from "@/shared/ui/badge";
import { Icon } from "@/shared/ui/icons";
import { CHANNEL_LABELS, type Channel } from "@shared/post-content";

/** Một kênh của bài: đang ở đâu, và việc còn làm được với kênh đó. */
export function ChannelRow({ channel, name, variant, status, note, children }: { channel: Channel; name?: string; variant: BadgeProps["variant"]; status: string; note?: string; children?: ReactNode }) {
  return (
    <section aria-label={CHANNEL_LABELS[channel]} className="grid gap-2 px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Icon name={channel} size={16} className="flex-none text-muted-foreground" />
        <b className="font-semibold">{CHANNEL_LABELS[channel]}</b>
        {name && <span className="min-w-0 break-words text-[13px] text-muted-foreground">{name}</span>}
        <Badge variant={variant} className="ml-auto">{status}</Badge>
      </div>
      {note && <p className="m-0 break-words text-[13px] text-muted-foreground">{note}</p>}
      <div className="flex flex-wrap items-center gap-1.5 empty:hidden">{children}</div>
    </section>
  );
}
