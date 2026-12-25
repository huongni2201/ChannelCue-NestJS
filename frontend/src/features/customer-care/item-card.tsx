import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { cn } from "@/shared/lib/utils";
import { STATUS_LABEL, type OutreachItem } from "./types";

const STATUS_COLOR: Record<string, string> = { draft: "bg-muted text-muted-foreground", approved: "bg-primary-soft text-accent", sending: "bg-warning-soft text-warning", sent: "bg-primary-soft text-success", failed: "bg-destructive-soft text-destructive", skipped: "bg-muted text-muted-foreground" };
const when = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return !d || Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};
const initials = (name?: string) => String(name || "?").trim().split(/\s+/).slice(-2).map((w) => w[0]).join("").toUpperCase();
const linkBtn = buttonVariants({ variant: "outline" });

interface Handlers { approve: () => void; send: () => void; skip: () => void; remove: () => void; saveText: (text: string) => Promise<boolean> }

export function OutreachCard({ item: it, ...h }: { item: OutreachItem } & Handlers) {
  const { state } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(it.text);
  const st = it.status;
  const account = it.accountId ? state?.accounts.find((a) => a.id === it.accountId) : null;

  const save = async () => {
    if (!draft.trim()) return toast("Nội dung không được để trống");
    if (await h.saveText(draft)) setEditing(false);
  };

  return (
    <article className="grid gap-2 border-b py-3 last:border-b-0">
      <header className="flex items-center gap-2.5">
        <span className="grid size-8 flex-none place-items-center rounded-full bg-primary-soft text-xs font-semibold text-accent">{initials(it.author)}</span>
        <div className="min-w-0">
          <b>{it.author || "(không rõ tên)"}</b>
          <span className="block truncate font-mono text-xs text-muted-foreground">{it.phone || "chưa có SĐT"}{it.groupName ? ` · ${it.groupName}` : ""}</span>
        </div>
        <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs", STATUS_COLOR[st])}>{STATUS_LABEL[st] || st}</span>
        <span className="text-xs text-muted-foreground" title="soạn lúc">{when(it.draftedAt || it.createdAt)}</span>
      </header>
      {it.snippet && <p className="m-0 line-clamp-2 rounded-lg bg-muted px-2.5 py-1.5 text-xs" title="bài viết gốc">{it.snippet}</p>}
      {editing && st !== "sending" ? (
        <>
          <Textarea rows={4} className="font-mono" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="flex gap-1.5"><Button variant="default" onClick={save}>Lưu</Button><Button onClick={() => { setEditing(false); setDraft(it.text); }}>Huỷ</Button></div>
        </>
      ) : (
        <>
          <p className="m-0 whitespace-pre-wrap break-words text-foreground">{it.text}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{it.text.length} ký tự</span>
            <span className="rounded-full bg-muted px-2 py-0.5">{it.source === "ai" ? `AI${it.model ? ` · ${it.model}` : ""}` : "mẫu"}</span>
            {account && <span className="rounded-full bg-muted px-2 py-0.5">{account.label}</span>}
            {it.sentAt && <span>gửi {when(it.sentAt)}</span>}
            {it.error && <span className="text-destructive">{it.error}</span>}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {st === "draft" && <Button variant="default" onClick={h.approve}><Icon name="check" size={14} />Duyệt</Button>}
        {st === "approved" && <Button variant="default" onClick={h.send}><Icon name="send" size={14} />Gửi ngay</Button>}
        {st === "failed" && <Button variant="default" onClick={h.approve}><Icon name="refresh" size={14} />Thử lại</Button>}
        {!editing && st !== "sent" && st !== "sending" && <Button onClick={() => setEditing(true)}><Icon name="edit" size={14} />Sửa</Button>}
        {it.profileUrl && <a className={linkBtn} href={it.profileUrl} target="_blank" rel="noopener noreferrer">Trang cá nhân ↗</a>}
        {it.postUrl && <a className={linkBtn} href={it.postUrl} target="_blank" rel="noopener noreferrer">Bài gốc ↗</a>}
        {it.threadUrl && <a className={linkBtn} href={it.threadUrl} target="_blank" rel="noopener noreferrer">Hội thoại ↗</a>}
        {st !== "sent" && st !== "sending" && <Button className="ml-auto" onClick={h.skip}>Bỏ qua</Button>}
        {st !== "sending" && <Button className={cn(st === "sent" && "ml-auto", "text-destructive")} onClick={h.remove}>Xoá</Button>}
      </div>
    </article>
  );
}
