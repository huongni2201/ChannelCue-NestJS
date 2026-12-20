import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Chip } from "@/shared/ui/choice";
import { toast } from "@/shared/ui/toast";
import { postsApi, type AdaptPlatform } from "./api";

const ADAPT_PLATFORMS: readonly (readonly [AdaptPlatform, string])[] = [
  ["facebook", "Facebook"],
  ["tiktok", "TikTok"],
  ["reels", "Reels"],
  ["youtube", "YouTube"],
];

export function AdaptPanel({ content, setContent, open }: {
  content: string;
  setContent: (text: string) => void;
  open: boolean;
}) {
  const [adaptPlatforms, setAdaptPlatforms] = useState<AdaptPlatform[]>(["facebook", "tiktok"]);
  const [adapting, setAdapting] = useState(false);
  const [adapted, setAdapted] = useState<Partial<Record<AdaptPlatform, string>> | null>(null);
  const toggleAdaptPlatform = (p: AdaptPlatform) =>
    setAdaptPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  const runAdapt = async () => {
    if (!content.trim()) return toast("Nhập ý tưởng vào ô nội dung trước");
    if (!adaptPlatforms.length) return toast("Chọn ít nhất một nền tảng");
    setAdapting(true);
    try {
      const res = await postsApi.adapt(content, adaptPlatforms);
      setAdapted(res);
    } catch (e) {
      toast((e as Error).message);
    }
    setAdapting(false);
  };

  if (!open) return null;
  return (
    <div className="mt-2 grid gap-2 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {ADAPT_PLATFORMS.map(([p, label]) => (
          <Chip key={p} active={adaptPlatforms.includes(p)} onClick={() => toggleAdaptPlatform(p)}>{label}</Chip>
        ))}
        <Button size="sm" variant="default" className="ml-auto" disabled={adapting} onClick={runAdapt}>
          {adapting ? "Đang viết…" : "Tạo bản viết"}
        </Button>
      </div>
      {adapted && (
        <div className="grid gap-2">
          {ADAPT_PLATFORMS.filter(([p]) => typeof adapted[p] === "string").map(([p, label]) => (
            <div key={p} className="grid gap-1.5 rounded-lg border p-2.5 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{label}</span>
                <Button size="sm" variant="ghost" onClick={() => { setContent(adapted[p] || ""); toast(`Đã dùng bản ${label}`); }}>
                  Dùng bản này
                </Button>
              </div>
              <p className="m-0 whitespace-pre-wrap text-muted-foreground">{adapted[p]}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
