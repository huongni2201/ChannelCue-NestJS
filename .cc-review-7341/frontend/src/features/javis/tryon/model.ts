export const ASPECTS = [
  { id: "1:1", label: "1:1", hint: "Vuông · Bài đăng", ratio: 1 },
  { id: "16:9", label: "16:9", hint: "Ngang · YouTube", ratio: 16 / 9 },
  { id: "9:16", label: "9:16", hint: "Dọc · Reels/TikTok", ratio: 9 / 16 },
  { id: "4:3", label: "4:3", hint: "Ngang · Cổ điển", ratio: 4 / 3 },
  { id: "3:4", label: "3:4", hint: "Dọc · Lookbook", ratio: 3 / 4 },
  { id: "3:2", label: "3:2", hint: "Ngang · Ảnh thời trang", ratio: 3 / 2 },
  { id: "2:3", label: "2:3", hint: "Dọc · Chân dung", ratio: 2 / 3 },
] as const;

export const PROVIDER_NAME: Record<string, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  muse: "Muse AI",
  agy: "Antigravity (agy)",
};

export function closestAspect(width: number, height: number): string {
  if (!width || !height) return "9:16";
  const target = width / height;
  let best: string = ASPECTS[2].id;
  let bestDiff = Infinity;
  for (const a of ASPECTS) {
    const diff = Math.abs(Math.log(target / a.ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = a.id;
    }
  }
  return best;
}

export function relativeTime(iso?: string): string {
  if (!iso) return "";
  const diff = Math.max(0, Date.now() - Date.parse(iso));
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "vừa xong";
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}
