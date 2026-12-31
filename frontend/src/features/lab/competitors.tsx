import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { api } from "@/dashboard/api";
import { navigateTo } from "@/dashboard/navigation";
import { openComposer } from "@/features/planner/open-composer";
import { ActionButton, ConfirmButton } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { LoadFailed } from "@/shared/ui/load-failed";
import { dateTime } from "@/shared/lib/time";
import { holdField } from "@/shared/lib/field";

interface CompetitorPost {
  url: string;
  text: string;
  reactions: number | null;
  seenAt: string;
}

interface Competitor {
  id: string;
  url: string;
  label: string;
  accountId: string;
  posts: CompetitorPost[];
  lastScanAt: string | null;
  nextAt: string | null;
}

const MAX_COMPETITORS = 20;

function medianOf(posts: CompetitorPost[]): number | null {
  const nums = posts
    .slice(0, 20)
    .map((p) => p.reactions)
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r) && r >= 0);
  if (nums.length < 5) return null;
  nums.sort((a, b) => a - b);
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function summarizeTopic(text: string): string {
  const firstLine = text.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || text.trim();
  return firstLine.slice(0, 120);
}

export function CompetitorsSection() {
  const { state } = useApp();
  const fbAccounts = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const [list, setList] = useState<Competitor[]>([]);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [accountId, setAccountId] = useState(fbAccounts[0]?.id || "");

  const load = useCallback(async () => {
    setList(await api<Competitor[]>("GET", "/api/competitors"));
  }, []);
  const [loadError, setLoadError] = useState("");
  const retryLoad = () => load().then(() => setLoadError(""), (e: Error) => setLoadError(e.message));

  useEffect(() => {
    void retryLoad();
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!accountId && fbAccounts[0]?.id) setAccountId(fbAccounts[0].id);
  }, [fbAccounts, accountId]);

  const viralPosts = useMemo(() => {
    const items: { competitor: Competitor; post: CompetitorPost; ratio: number }[] = [];
    for (const c of list) {
      const med = medianOf(c.posts || []);
      if (med === null || med <= 0) continue;
      for (const p of c.posts || []) {
        if (typeof p.reactions === "number" && p.reactions >= med * 3) {
          items.push({ competitor: c, post: p, ratio: p.reactions / med });
        }
      }
    }
    return items.sort((a, b) => b.ratio - a.ratio);
  }, [list]);

  const openVideoStudio = async (post: CompetitorPost) => {
    const topic = summarizeTopic(post.text);
    const copied = await navigator.clipboard?.writeText(topic).then(() => true, () => false);
    navigateTo("video-studio");
    toast(copied ? "Đã chép chủ đề, dán vào Dựng video" : `Chưa chép được chủ đề: ${topic}`);
  };

  return (
    <Card className="grid gap-3">
      {loadError && <LoadFailed error={loadError} retry={retryLoad} />}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Theo dõi Page đối thủ</h3>
          <p className="m-0 text-xs text-muted-foreground">
            Quét tự động mỗi 24–26 giờ (10 bài mới nhất/Page, tối đa {MAX_COMPETITORS} Page) để phát hiện bài nổi bật ≥ 3× mức thường.
          </p>
        </div>
        <span className="text-xs text-muted-foreground">{list.length}/{MAX_COMPETITORS} Page</span>
      </div>

      <div className="grid gap-2 md:grid-cols-[1fr_180px_180px_auto]">
        <Input
          aria-label="Link Page đối thủ"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.facebook.com/tenpage"
        />
        <Input
          aria-label="Tên gợi nhớ"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Tên gợi nhớ (tuỳ chọn)"
        />
        <Select aria-label="Tài khoản đọc Page" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {fbAccounts.length ? (
            fbAccounts.map((a) => <option key={a.id} value={a.id}>{a.profileName || a.label}</option>)
          ) : (
            <option value="">Chưa có tài khoản Facebook</option>
          )}
        </Select>
        <ActionButton
          size="sm"
          variant="default"
          disabled={!fbAccounts.length || list.length >= MAX_COMPETITORS}
          onAction={async () => {
            await api("POST", "/api/competitors", { url, label, accountId });
            setUrl("");
            setLabel("");
            toast("Đã thêm Page đối thủ");
            await load();
          }}
        >
          Thêm Page
        </ActionButton>
      </div>

      {list.length > 0 && (
        <div className="grid gap-1.5">
          {list.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-[13px]">
              <a href={c.url} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
                {c.label}
              </a>
              <span className="text-xs text-muted-foreground">
                {c.posts?.length || 0} bài
                {c.lastScanAt ? ` · quét lúc ${dateTime(c.lastScanAt)}` : " · chưa quét"}
              </span>
              <div className="ml-auto flex gap-1.5">
                <ActionButton
                  size="sm"
                  variant="ghost"
                  onAction={async () => {
                    const r = await api<{ added: number; outliers: CompetitorPost[] }>("POST", `/api/competitors/${c.id}/scan`);
                    toast(`Đã quét ${c.label}: +${r.added} bài mới, ${r.outliers.length} bài nổi bật`);
                    await load();
                  }}
                >
                  Quét ngay
                </ActionButton>
                <ConfirmButton
                  size="sm"
                  variant="ghost"
                  onConfirm={async () => {
                    await api("DELETE", `/api/competitors/${c.id}`);
                    await load();
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {viralPosts.length > 0 && (
        <div className="grid gap-2">
          <h4 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Bài nổi bất thường ({viralPosts.length})
          </h4>
          {viralPosts.map(({ competitor, post, ratio }) => (
            <div key={post.url} className="grid gap-1.5 rounded-lg border p-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{competitor.label}</strong>
                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                  ×{ratio.toFixed(1)} so với thường
                </span>
                <span className="text-xs text-muted-foreground">
                  {post.reactions?.toLocaleString("vi-VN")} cảm xúc
                </span>
                <a href={post.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-primary hover:underline">
                  Xem bài gốc
                </a>
              </div>
              <p className="m-0 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{post.text || "(Không có chữ)"}</p>
              <div className="flex flex-wrap gap-1.5">
                <ActionButton
                  size="sm"
                  variant="default"
                  onAction={async () => {
                    const sameField = holdField();
                    const res = await api<{ content: string }>("POST", "/api/competitors/remake", post);
                    sameField();
                    openComposer({ content: res.content });
                  }}
                >
                  Viết bản của mình
                </ActionButton>
                <Button size="sm" variant="ghost" onClick={() => openVideoStudio(post)}>
                  Làm video
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
