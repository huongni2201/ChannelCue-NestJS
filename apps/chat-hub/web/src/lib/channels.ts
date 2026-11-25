// Channel display data. Keys are the channel ids the backend stores on each conversation.

interface ChannelInfo { name: string; color: string; badge: string }

export const CHANNELS: Record<string, ChannelInfo> = {
  zalo: { name: "Zalo", color: "var(--zalo)", badge: "Z" },
  zalo2: { name: "Zalo 2", color: "var(--zalo)", badge: "Z2" },
  zalo3: { name: "Zalo 3", color: "var(--zalo)", badge: "Z3" },
  "zalo-oa": { name: "Zalo OA", color: "var(--oa)", badge: "OA" },
  fb: { name: "Fanpage", color: "var(--fb)", badge: "f" },
  telegram: { name: "Telegram", color: "var(--tg)", badge: "T" },
  web: { name: "Website", color: "var(--web)", badge: "W" },
};

// Older rows used these spellings.
const CHANNEL_ALIASES: Record<string, string> = { zalooa: "zalo-oa", oa: "zalo-oa", facebook: "fb" };

/** One id per platform: folds the old spellings into the keys of CHANNELS. */
export const canonicalChannel = (key: string) => CHANNEL_ALIASES[key] ?? key;
export const channelInfo = (key: string): ChannelInfo | undefined => CHANNELS[canonicalChannel(key)];
export const channelName = (key: string) => channelInfo(key)?.name ?? key;

/** The server reports channel health as text; this is the "connected" value. */
export const isChannelRunning = (status?: string) => status === "đang chạy";
