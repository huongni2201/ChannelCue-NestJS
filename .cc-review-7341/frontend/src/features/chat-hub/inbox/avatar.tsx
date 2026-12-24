import { channelInfo } from "../channels";
import type { Conversation } from "../types";
import { cn } from "@/shared/lib/utils";

const FALLBACK = { name: "?", color: "#888", badge: "?" };

export function ConversationAvatar({ conversation, large }: { conversation: Pick<Conversation, "channel" | "name">; large?: boolean }) {
  const channel = channelInfo(conversation.channel) ?? FALLBACK;
  return (
    <div className={cn("relative grid shrink-0 place-items-center rounded-full font-bold text-white", large ? "size-10" : "size-[38px]")} style={{ background: channel.color }}>
      {(conversation.name || channel.name).trim().charAt(0).toUpperCase()}
      <i title={channel.name} className="absolute -bottom-[3px] -right-[3px] grid h-4 min-w-4 place-items-center rounded-lg border-2 border-card px-0.5 text-[10px] not-italic" style={{ background: channel.color }}>{channel.badge}</i>
    </div>
  );
}
