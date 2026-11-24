import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CampaignEditor } from "../campaigns/editor";
import type { Campaign } from "../campaigns/types";

const HOW: Record<string, string> = { live: "AI viết và đăng luôn", queue: "AI viết, chờ bạn duyệt ở mục Duyệt", dry: "chỉ thử, không đăng" };
const HISTORY_LABEL: Record<string, string> = { ok: "Đã bình luận", queued: "Chờ duyệt", failed: "Lỗi", skip: "Bỏ qua", scan: "Quét", dry: "Thử" };
const RUNNING_RECHECK_MS = 5000;

/** Per-group "comment on new posts automatically": shows the campaign for this account+group, or a quick form to create one. */
export function AutoCommentBox({ accountId, group }: { accountId: string; group: { id: string; name: string } }) {
  const [campaign, setCampaign] = useState<Campaign | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [interval, setIntervalMin] = useState("30");
  const [limit, setLimit] = useState("10");
  const [keywords, setKeywords] = useState("");
  const [editor, setEditor] = useState<{ campaign?: Campaign; preset?: Partial<Campaign> } | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await api<(Campaign & { lastRunAt?: string })[]>("GET", "/api/campaigns");
      setCampaign(list.find((x) => x.accountId === accountId && x.groups.some((y) => y.id === group.id)) ?? null); setError("");
    } catch (e) { setError((e as Error).message); }
  }, [accountId, group.id]);
  useEffect(() => { setCampaign(undefined); void load(); }, [load]);
  useEffect(() => { if (!campaign?.running) return; const t = setTimeout(load, RUNNING_RECHECK_MS); return () => clearTimeout(t); }, [campaign, load]);

  const preset = (): Partial<Campaign> => ({
    name: `Bình luận AI · ${group.name}`, accountId, groups: [{ id: group.id, name: group.name }], aiMode: true,
    intervalMin: Number(interval), dailyLimit: Number(limit) || 10, keywords: keywords.split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
  });
  const turnOn = async () => {
    try {
      const n = await api<{ id: string }>("POST", "/api/campaigns", { ...preset(), active: true, dryRun: false, confirmLive: true });
      toast("Đã bật tự bình luận, đang quét lượt đầu");
      api("POST", `/api/campaigns/${n.id}/run`).catch(() => {});
    } catch (e) { toast((e as Error).message); }
    setTimeout(load, 800);
  };
  const call = async (fn: () => Promise<unknown>, message: string, after = 0) => {
    try { await fn(); toast(message); } catch (e) { toast((e as Error).message); }
    setTimeout(load, after);
  };

  if (error) return <Card className="text-destructive">{error}</Card>;
  if (campaign === undefined) return <Card className="text-muted-foreground">Đang tải chế độ tự bình luận…</Card>;

  const editorDialog = editor && <CampaignEditor campaign={editor.campaign} preset={editor.preset} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void load(); }} />;
  if (!campaign) {
    return (
      <Card className="grid gap-2">
        <div className="flex items-center gap-3"><h3 className="m-0 text-[13.5px] font-semibold">Tự bình luận bài mới</h3><span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">Đang tắt</span></div>
        <p className="m-0 text-muted-foreground">Cứ mỗi khoảng thời gian, app đọc bài mới trong nhóm này, AI viết bình luận theo nội dung từng bài và đăng bằng tài khoản đang chọn. Mỗi bài chỉ bình luận một lần.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[13px] text-muted-foreground">Quét mỗi<Select className="mt-1 w-auto text-foreground" value={interval} onChange={(e) => setIntervalMin(e.target.value)}><option value="15">15 phút</option><option value="30">30 phút</option><option value="60">1 giờ</option><option value="180">3 giờ</option></Select></label>
          <label className="text-[13px] text-muted-foreground">Tối đa / ngày<Input className="mt-1 w-24 text-foreground" type="number" min={1} max={50} value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
          <label className="min-w-[200px] flex-1 text-[13px] text-muted-foreground">Chỉ bài có từ khoá (để trống = mọi bài mới)<Input className="mt-1 text-foreground" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="vd: cần mua, báo giá, tư vấn" /></label>
        </div>
        <div className="flex gap-2"><Button size="sm" variant="default" onClick={turnOn}>Bật tự bình luận</Button><Button size="sm" variant="ghost" onClick={() => setEditor({ preset: { ...preset(), active: true } })}>Tuỳ chỉnh thêm (lời nhắc AI, ảnh, page)…</Button></div>
        {editorDialog}
      </Card>
    );
  }

  const day = new Date().toDateString();
  const today = (campaign.history ?? []).filter((h) => ["ok", "queued"].includes(h.status) && new Date(h.at).toDateString() === day).length;
  const lastRunAt = (campaign as Campaign & { lastRunAt?: string }).lastRunAt;
  return (
    <Card className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold">Tự bình luận bài mới</h3>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs", campaign.active ? "bg-primary-soft text-success" : "bg-muted text-muted-foreground")}>{campaign.running ? "Đang quét…" : campaign.active ? "Đang bật" : "Đang tắt"}</span>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" disabled={campaign.running} onClick={() => call(() => api("POST", `/api/campaigns/${campaign.id}/run`), "Đang quét nhóm, khoảng 1 phút", 1500)}>Quét ngay</Button>
          <Button size="sm" variant={campaign.active ? "outline" : "default"} onClick={() => call(() => api("PATCH", `/api/campaigns/${campaign.id}`, { active: !campaign.active, confirmLive: true }), campaign.active ? "Đã tắt" : "Đã bật")}>{campaign.active ? "Tắt" : "Bật"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditor({ campaign })}>Sửa</Button>
        </div>
      </div>
      <p className="m-0 text-muted-foreground">
        Mỗi {campaign.intervalMin >= 60 ? `${campaign.intervalMin / 60} giờ` : `${campaign.intervalMin} phút`} · {campaign.keywords.length ? `bài có: ${campaign.keywords.join(", ")}` : "mọi bài mới"} · hôm nay {today}/{campaign.dailyLimit} · {HOW[campaign.how ?? ""] || ""}
        {lastRunAt ? ` · quét lần cuối ${new Date(lastRunAt).toLocaleTimeString("vi-VN")}` : ""}
      </p>
      {!!campaign.history?.length && (
        <div className="grid gap-1 text-xs">
          {campaign.history.slice(0, 6).map((h, i) => (
            <div key={i}><span className="rounded-full bg-muted px-2 py-0.5">{HISTORY_LABEL[h.status] || h.status}</span>{" "}
              {h.url && <><a className="text-primary" href={h.url} target="_blank" rel="noopener noreferrer">bài</a>{" "}</>}{h.text || h.note || h.error} <span className="text-muted-foreground">{new Date(h.at).toLocaleTimeString("vi-VN")}</span></div>
          ))}
        </div>
      )}
      {editorDialog}
    </Card>
  );
}
