import { channelInfo } from "@/lib/channels";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";

const FALLBACK = { name: "?", color: "#888", badge: "?" };
const SIZES = { sm: "size-7 text-xs", md: "size-11 text-base", lg: "size-10" };

/** Initial on the platform's colour; the corner badge says which platform the chat came from (hidden at `sm`, inside a chat). */
export function ConversationAvatar({ conversation, size = "md" }: { conversation: Pick<Conversation, "channel" | "name">; size?: keyof typeof SIZES }) {
  const channel = channelInfo(conversation.channel) ?? FALLBACK;
  return (
    <div className={cn("relative grid shrink-0 place-items-center rounded-full font-bold text-white", SIZES[size])} style={{ background: channel.color }}>
      {(conversation.name || channel.name).trim().charAt(0).toUpperCase()}
      {size !== "sm" && <i title={channel.name} className="absolute -bottom-[3px] -right-[3px] grid h-4 min-w-4 place-items-center rounded-lg border-2 border-card px-0.5 text-[8px] not-italic" style={{ background: channel.color }}>{channel.badge}</i>}
    </div>
  );
}
