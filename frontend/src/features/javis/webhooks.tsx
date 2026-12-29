import { useCallback, useState } from "react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { attempt, time } from "./brain-data";
import { useArmed } from "@/shared/ui/action-button";

const EVENT_NAME: Record<string, string> = { "inbox.new": "Có tin nhắn/bình luận mới", "remarketing.sent": "Đã gửi remarketing", "studio.done": "Tạo ảnh/video xong", "competitor.viral": "Bài của đối thủ tăng đột biến" };
interface Hook { id: string; url: string; events: string[]; lastAt?: string; lastStatus?: string | number }

export function WebhooksTab() {

  const [url, setUrl] = useState("");
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = all events (the default)
  const read = useCallback((signal: AbortSignal) => get<{ events: string[]; hooks: Hook[] }>("/api/hooks", signal), []);
  const { data, error, reload: load } = useRemote(read);
  if (!data) return <p role="status">{error ?? "Đang tải…"} {error && <Button onClick={load}>Thử lại</Button>}</p>;

  const selected = picked ?? new Set(data.events);
  const toggle = (e: string) => { const n = new Set(selected); if (!n.delete(e)) n.add(e); setPicked(n); };
  return (
    <div className="grid gap-3.5">
      <p className="text-muted-foreground">Gửi sự kiện sang Zapier, Google Sheet… bằng một lệnh POST JSON tới địa chỉ bạn nhập.</p>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Thêm webhook</h3>
        <Input aria-label="Địa chỉ webhook" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhook/..." />
        <div className="flex flex-wrap gap-4">
          {data.events.map((e) => <label key={e} className="flex items-center gap-1.5"><input type="checkbox" className="accent-primary" checked={selected.has(e)} onChange={() => toggle(e)} /> {EVENT_NAME[e] || e}</label>)}
        </div>
        <div><Button variant="default" size="sm" onClick={async () => { if (await attempt(() => api("POST", "/api/hooks", { url: url.trim(), events: [...selected] }))) { toast("Đã lưu"); setUrl(""); await load(); } }}>Lưu webhook</Button></div>
      </Card>
      {data.hooks.map((h) => <HookRow key={h.id} hook={h} onChange={load} />)}
      {!data.hooks.length && <div className="py-6 text-center text-muted-foreground">Chưa có webhook nào.</div>}
    </div>
  );
}

function HookRow({ hook: h, onChange }: { hook: Hook; onChange: () => Promise<void> }) {
  const [armed, setArmed] = useArmed();
  const test = async () => {
    try {
      const r = await api<Hook>("POST", `/api/hooks/${h.id}/test`);
      toast(`Kết quả: ${r.lastStatus}`);
      await onChange();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <Card className="flex items-center gap-3">
      <div className="min-w-0">
        <strong className="break-all">{h.url}</strong>
        <div className="text-muted-foreground">{h.events.map((e) => EVENT_NAME[e] || e).join(" · ")} · lần gần nhất: {h.lastAt ? `${time(h.lastAt)} → ${h.lastStatus}` : "chưa gửi"}</div>
      </div>
      <div className="ml-auto flex shrink-0 gap-1.5">
        <Button size="sm" onClick={test}>Gửi thử</Button>
        <Button size="sm" variant="ghost" onClick={async () => { if (!armed) return setArmed(true); if (await attempt(() => api("DELETE", `/api/hooks/${h.id}`))) await onChange(); }}>{armed ? "Bấm lần nữa để xoá" : "Xoá"}</Button>
      </div>
    </Card>
  );
}
