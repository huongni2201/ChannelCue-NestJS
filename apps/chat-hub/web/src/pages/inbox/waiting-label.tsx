import type { Conversation } from "@/lib/types";

const WAITING_THRESHOLD_MINUTES = 5;

const formatWaiting = (minutes: number) =>
  minutes < 60 ? minutes + "p" : minutes < 1440 ? Math.floor(minutes / 60) + "g" : Math.floor(minutes / 1440) + "n";

// The customer wrote last and nobody (bot or human) answered for over 5 minutes → red "chờ …".
export function WaitingLabel({ conversation }: { conversation: Conversation }) {
  if (conversation.last_role !== "khach" || conversation.resolved) return null;
  const minutes = Math.floor((Date.now() - conversation.updated_at) / 60e3);
  if (minutes < WAITING_THRESHOLD_MINUTES) return null;
  return <span className="inline-block whitespace-nowrap text-[11px] font-semibold text-destructive" title="Khách đang chờ trả lời">⏱ chờ {formatWaiting(minutes)}</span>;
}
