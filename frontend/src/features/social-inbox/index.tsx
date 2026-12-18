import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip, Segmented } from "@/shared/ui/choice";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { Avatar, ThreadView } from "./thread";
import { AutoStepChips, CommentRulesPanel, type InboxAuto } from "./comment-rules";
import { THREAD_FILTERS, clock, groupThreads, platformOf, preview, shortTime, threadMatches, type InboxData, type ThreadFilter } from "./model";

const POLL_MS = 60_000;

interface PostFunnelRow {
  postUrl: string;
  title: string;
  comments: number;
  replied: number;
  dms: number;
  phones: number;
}

function PostFunnelPanel() {
  const [rows, setRows] = useState<PostFunnelRow[] | null>(null);
  const [days, setDays] = useState(30);

  const load = useCallback(async (d: number) => {
    try {
      setRows(await api<PostFunnelRow[]>("GET", `/api/inbox/post-report?days=${d}`));
    } catch (e) {
      toast((e as Error).message);
      setRows((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => { void load(days); }, [days, load]);

  return (
    <Card className="mb-3 grid gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Bài nào ra khách</h3>
          <p className="m-0 text-xs text-muted-foreground">Số bình luận, trả lời tự động, tin nhắn và SĐT thu được theo từng bài trong {days} ngày.</p>
        </div>
        <div className="ml-auto flex gap-1.5" role="group" aria-label="Khoảng thời gian báo cáo">
          {[7, 30, 90].map((d) => (
            <Chip key={d} active={days === d} onClick={() => setDays(d)}>{d} ngày</Chip>
          ))}
        </div>
      </div>

      {rows === null ? (
        <div className="text-xs text-muted-foreground">Đang tải…</div>
      ) : rows.length === 0 ? (
        <div className="text-xs text-muted-foreground">Chưa có bài đăng nào.</div>
      ) : (
        <div className="max-h-[260px] overflow-auto rounded-lg border">
          <Table>
            <thead>
              <tr>
                <Th>Bài</Th>
                <Th className="text-right">Bình luận</Th>
                <Th className="text-right">Đã trả lời</Th>
                <Th className="text-right">Đã nhắn</Th>
                <Th className="text-right">SĐT</Th>
                <Th className="text-right">Link</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.postUrl} className="hover:bg-muted/30">
                  <Td className="max-w-[320px] truncate" title={r.title || r.postUrl}>{r.title || r.postUrl}</Td>
                  <Td className="text-right tabular-nums">{r.comments}</Td>
                  <Td className="text-right tabular-nums">{r.replied}</Td>
                  <Td className="text-right tabular-nums">{r.dms}</Td>
                  <Td className="text-right font-semibold tabular-nums">{r.phones}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <a href={r.postUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline hover:opacity-80">Mở bài</a>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}

export const InboxMessages = () => <InboxTab kind="message" />;
export const InboxComments = () => <InboxTab kind="comment" />;

function InboxTab({ kind }: { kind: "message" | "comment" }) {
  const [data, setData] = useState<InboxData | null>(null);
  const [platform, setPlatform] = useState(""); // "" = every platform
  const [account, setAccount] = useState("");   // "" = every account of the platform
  const [filter, setFilter] = useState<ThreadFilter>("");
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => { setData(await api<InboxData>("GET", "/api/inbox")); }, []);
  const loadSafe = useCallback(() => load().catch((e) => toast(e.message)), [load]);
  useEffect(() => { void loadSafe(); const t = setInterval(() => load().catch(() => {}), POLL_MS); return () => clearInterval(t); }, [load, loadSafe]);

  const refreshAccount = async (id: string) => {
    try {
      toast("Đang quét… có thể mất 1–2 phút");
      const r = await api<{ note?: string; added: number }>("POST", `/api/inbox/refresh/${id}`);
      toast(r.note ?? `Xong: ${r.added} tin mới`);
      await load();
    } catch (e) { toast((e as Error).message); }
  };

  const accounts = data?.accounts ?? [];
  const threads = useMemo(() => groupThreads(data?.items.filter((it) => (it.kind === "comment") === (kind === "comment")) ?? []), [data, kind]);
  const unreadBy = (pick: (t: (typeof threads)[number]) => boolean) => threads.filter(pick).reduce((sum, t) => sum + t.unread, 0);

  const platforms = [...new Set([...accounts.map((a) => a.platform), ...threads.map((t) => t.platform)])];
  const platformAccounts = accounts.filter((a) => !platform || a.platform === platform);
  const visible = threads.filter((t) => (!platform || t.platform === platform) && (!account || t.accountId === account) && threadMatches(t, filter));
  const labelOf = (id: string) => accounts.find((a) => a.id === id)?.label || id;
  const open = threads.find((t) => t.key === selected) ?? null;
  const broken = accounts.filter((a) => a.error);

  const count = (n: number) => n > 0 && <b className="grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-none text-white">{n}</b>;

  return (
    <div>
      <p className="mb-3 text-muted-foreground">
        {kind === "comment" ? "Bình luận mới trên các bài app đã đăng." : "Tin nhắn Zalo/Messenger của khách."} Mỗi tài khoản được quét tối đa 10 phút/lần. Trả lời chỉ gửi khi bạn bấm, và tính vào giới hạn bình luận/ngày của Trợ lý AI.
      </p>
      {broken.map((a) => <div key={a.id} role="alert" className="mb-2 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-destructive"><strong>{a.label}:</strong> {a.error}</div>)}
      {kind === "comment" && <CommentRulesPanel />}
      {kind === "comment" && <PostFunnelPanel />}

      <div className="grid h-[calc(100dvh-250px)] min-h-[520px] overflow-hidden rounded-xl border bg-card shadow-sm lg:grid-cols-[360px_1fr]">
        <aside className={cn("flex min-h-0 flex-col border-r", open && "max-lg:hidden")}>
          <div className="flex flex-col gap-2 border-b p-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo nền tảng">
              <Chip active={!platform} onClick={() => { setPlatform(""); setAccount(""); }}>Tất cả{count(unreadBy(() => true))}</Chip>
              {platforms.map((id) => (
                <Chip key={id} active={platform === id} onClick={() => { setPlatform(id); setAccount(""); }}>
                  <i className="size-2 rounded-full" style={{ background: platformOf(id).color }} aria-hidden />{platformOf(id).name}{count(unreadBy((t) => t.platform === id))}
                </Chip>
              ))}
            </div>
            {platformAccounts.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo tài khoản">
                <Chip active={!account} onClick={() => setAccount("")}>Mọi tài khoản</Chip>
                {platformAccounts.map((a) => (
                  <Chip key={a.id} active={account === a.id} onClick={() => setAccount(account === a.id ? "" : a.id)} title={a.label}>
                    <i className="size-2 shrink-0 rounded-full" style={{ background: platformOf(a.platform).color }} aria-hidden /><span className="max-w-[150px] truncate">{a.label}</span>{count(unreadBy((t) => t.accountId === a.id))}
                  </Chip>
                ))}
              </div>
            )}
            <Segmented label="Lọc theo trạng thái" value={filter} onChange={setFilter} options={THREAD_FILTERS} />
          </div>

          <ul className="m-0 flex-1 list-none overflow-auto p-0">
            {visible.map((t) => {
              const autoItem = kind === "comment"
                ? [...t.items].reverse().find((it) => Boolean((it as { auto?: InboxAuto }).auto))
                : undefined;
              const auto = (autoItem as { auto?: InboxAuto } | undefined)?.auto;
              return (
                <li key={t.key} className={cn("border-b transition-colors hover:bg-background", t.key === selected && "bg-primary-soft hover:bg-primary-soft")}>
                  <button onClick={() => setSelected(t.key)} aria-current={t.key === selected} className="grid min-h-[68px] w-full grid-cols-[44px_1fr] items-center gap-3 px-3 py-2.5 text-left">
                    <Avatar name={t.author} platform={t.platform} />
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className={cn("min-w-0 flex-1 truncate", t.unread ? "font-bold" : "font-semibold")}>{t.author}</span>
                        <span className={cn("shrink-0 text-[11px]", t.unread ? "font-semibold text-primary" : "text-muted-foreground")}>{shortTime(t.lastAt)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span className={cn("min-w-0 flex-1 truncate text-[13px]", t.unread ? "font-semibold" : "text-muted-foreground")}>{preview(t)}</span>
                        {t.unread > 0 && <b className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-destructive px-1.5 text-[11px] leading-none text-white" aria-label={`${t.unread} tin mới`}>{t.unread}</b>}
                      </div>
                      {!account && <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground"><i className="size-1.5 shrink-0 rounded-full" style={{ background: platformOf(t.platform).color }} aria-hidden /><span className="truncate">{platformOf(t.platform).name} · {labelOf(t.accountId)}</span></div>}
                    </div>
                  </button>
                  {auto && auto.steps.length > 0 && (
                    <div className="px-3 pb-2.5 pl-[68px]">
                      <AutoStepChips auto={auto} />
                    </div>
                  )}
                </li>
              );
            })}
            {data && !visible.length && <li className="p-6 text-center text-muted-foreground">{threads.length ? "Không có cuộc nào khớp bộ lọc." : "Chưa có tin nào."}</li>}
            {!data && <li className="p-6 text-center text-muted-foreground">Đang tải…</li>}
          </ul>

          <details className="border-t text-[13px]">
            <summary className="cursor-pointer px-3 py-2 text-muted-foreground hover:text-foreground">Tài khoản quét tin ({platformAccounts.length})</summary>
            <div className="grid gap-2 px-3 pb-3">
              {platformAccounts.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold" title={a.label}>{a.label} {a.live && <Badge variant="info">{a.live}</Badge>}</div>
                    <div className="text-xs text-muted-foreground">Quét: {clock(a.lastPollAt)} · tới: {clock(a.nextAt)}</div>
                  </div>
                  <Button size="sm" onClick={() => refreshAccount(a.id)}>Làm mới</Button>
                </div>
              ))}
              {!platformAccounts.length && <div className="text-muted-foreground">Chưa có tài khoản Facebook/Zalo.</div>}
            </div>
          </details>
        </aside>

        <section className={cn("flex min-h-0 flex-col", !open && "max-lg:hidden")}>
          {open ? <ThreadView thread={open} accountLabel={labelOf(open.accountId)} onBack={() => setSelected(null)} onChange={loadSafe} /> : (
            <div className="m-auto max-w-[340px] p-6 text-center text-muted-foreground">
              <p className="m-0 text-[28px]" aria-hidden>💬</p>
              <p>Chọn một cuộc chat bên trái để xem và trả lời. Dùng chip nền tảng để biết tin đến từ Facebook hay Zalo.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
