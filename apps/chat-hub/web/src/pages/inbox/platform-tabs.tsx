import { useMemo } from "react";
import { CHANNELS, canonicalChannel, channelInfo } from "@/lib/channels";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "" = every platform; otherwise a canonical channel id from CHANNELS. */
export type PlatformId = string;

const channelOrder = (key: string) => { const index = Object.keys(CHANNELS).indexOf(key); return index < 0 ? 99 : index; };

interface Props { conversations: Conversation[]; value: PlatformId; onChange: (id: PlatformId) => void }

/** One chip per platform that has chats, with how many are unread — tells at a glance where messages come from. */
export function PlatformTabs({ conversations, value, onChange }: Props) {
  const tabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of conversations) { const key = canonicalChannel(c.channel); counts.set(key, (counts.get(key) ?? 0) + (c.unread_count > 0 ? 1 : 0)); }
    if (value && !counts.has(value)) counts.set(value, 0); // keep the chosen chip visible even when it empties out
    return [...counts].sort(([a], [b]) => channelOrder(a) - channelOrder(b) || a.localeCompare(b));
  }, [conversations, value]);
  if (tabs.length < 2 && !value) return null; // a single platform needs no filter

  const totalUnread = tabs.reduce((sum, [, unread]) => sum + unread, 0);
  const chip = (active: boolean) => cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[13px] hover:bg-background", active && "border-primary bg-primary-soft font-semibold text-primary");
  const badge = (unread: number) => unread > 0 && <b className="grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-none text-white">{unread}</b>;

  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo nền tảng">
      <button aria-pressed={!value} onClick={() => onChange("")} className={chip(!value)} aria-label={`Tất cả nền tảng, ${totalUnread} cuộc chưa đọc`}>Tất cả{badge(totalUnread)}</button>
      {tabs.map(([key, unread]) => {
        const info = channelInfo(key);
        return (
          <button key={key} aria-pressed={value === key} onClick={() => onChange(value === key ? "" : key)} className={chip(value === key)} aria-label={`${info?.name ?? key}, ${unread} cuộc chưa đọc`}>
            <i className="size-2 shrink-0 rounded-full" style={{ background: info?.color ?? "#888" }} aria-hidden />{info?.name ?? key}{badge(unread)}
          </button>
        );
      })}
    </div>
  );
}
