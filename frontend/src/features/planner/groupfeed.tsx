import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { openAddChannel } from "@/dashboard/add-channel";
import { openComposer } from "@/features/planner/open-composer";
import { createStore } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { AutoCommentBox } from "./auto-comment";
import { Picture } from "./picture";
import { PostChip } from "./post-chip";
import { normTarget, type Post, type Target } from "./post-model";
import { timeOfDay } from "@/shared/lib/time";

interface Group { id: string; name: string; url: string; picture?: string }
interface FeedPost { author?: string; url: string; text?: string; imgAlt?: string; image?: string }
type FeedState = { status: "loading"; started: number } | { status: "error"; error: string } | { status: "done"; posts: FeedPost[]; at: number };

// Kept at module level: results attach to the group, not to the panel, so switching group or tab keeps posts and progress.
const selection = createStore<{ accountId: string | null; groupId: string | null }>({ accountId: null, groupId: null });
const feeds = createStore<Record<string, FeedState>>({});
const groupLists = new Map<string, { groups: Group[]; at?: number }>();
const FACEBOOK_POST = /^https:\/\/(www|m|web)\.facebook\.com\//;

export function GroupFeedTab() {
  const { state } = useApp();
  const fbs = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const sel = selection.use();
  const accountId = fbs.some((a) => a.id === sel.accountId) ? sel.accountId! : fbs[0]?.id;
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  // Lượt đọc thật gắn với đúng tài khoản đã bấm: đổi tài khoản không tự quét tiếp.
  const [asked, setAsked] = useState({ id: "", n: 0 });
  const nonce = asked.id === accountId ? asked.n : 0;
  const refresh = () => setAsked({ id: accountId ?? "", n: nonce + 1 });
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    const fresh = nonce > 0;
    setError("");
    (async () => {
      try {
        type List = { groups: Group[]; at?: number };
        let r: List | undefined = !fresh ? groupLists.get(accountId) : undefined;
        if (!r) {
          r = await api<List>("GET", `/api/accounts/${accountId}/groups${fresh ? "" : "?cached=1"}`);
          if (r.at) groupLists.set(accountId, r);
        }
        if (live) { setGroups(r.groups); setUnread(!r.at); }
      } catch (e) { if (live) { setGroups([]); setError((e as Error).message); } }
    })();
    setGroups(null);
    return () => { live = false; };
  }, [accountId, nonce]);

  if (!fbs.length) return <div className="py-8 text-center text-muted-foreground">Thêm một kênh Facebook để xem bài trong các group đã tham gia.<br /><Button variant="default" size="sm" className="mt-2" onClick={openAddChannel}>Thêm kênh</Button></div>;
  const group = groups?.find((g) => g.id === sel.groupId);
  return (
    <div className="grid gap-4 md:grid-cols-[240px_1fr]">
      <aside className="grid content-start gap-2">
        <div className="flex flex-wrap gap-1.5">{fbs.map((a) => <button key={a.id} title={a.label} onClick={() => selection.set({ accountId: a.id, groupId: null })} className={cn("rounded-full p-1", a.id === accountId && "bg-primary-soft ring-2 ring-primary")}><AccountAvatar account={a} className="size-8" /></button>)}</div>
        <Input aria-label="Tìm group" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm group…" />
        <div className="grid max-h-[60vh] gap-1 overflow-auto">
          {!groups && !error && <div className="text-muted-foreground">Đang tải…</div>}
          {error && <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">{error}</div>}
          {groups?.filter((g) => !query || g.name.toLowerCase().includes(query.toLowerCase())).map((g) => (
            <button key={g.id} onClick={() => selection.set({ accountId: accountId!, groupId: g.id })} className={cn("flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted", g.id === sel.groupId && "bg-primary-soft")}>
              <Picture src={g.picture} name={g.name} className="size-7" /><span className="min-w-0 truncate text-[13px]">{g.name}</span>
            </button>
          ))}
          {groups && <Button size="sm" variant="ghost" onClick={refresh}>{error ? "Thử lại" : unread ? "Đọc danh sách nhóm" : "Tải lại danh sách"}</Button>}
        </div>
      </aside>
      <div className="min-w-0">{group && accountId ? <GroupPanel key={`${accountId}:${group.id}`} accountId={accountId} group={group} /> : <div className="py-8 text-center text-muted-foreground">Chọn một group bên trái để xem bài và lên lịch bình luận.</div>}</div>
    </div>
  );
}

function GroupPanel({ accountId, group }: { accountId: string; group: Group }) {
  const { state } = useApp();
  const key = `${accountId}:${group.id}`;
  const feed = feeds.use()[key];
  const [url, setUrl] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (feed?.status !== "loading") return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [feed?.status]);

  const target: Target[] = [{ accountId, type: "group", targetId: group.id, targetName: group.name, picture: group.picture || "" }];
  const scheduled = ((state?.posts ?? []) as Post[]).filter((p) => p.targets.some((t) => normTarget(t).accountId === accountId && normTarget(t).targetId === group.id));
  const read = async () => {
    const fresh = feed?.status === "done";
    const st: FeedState = { status: "loading", started: Date.now() };
    feeds.set((f) => ({ ...f, [key]: st }));
    try {
      const { posts } = await api<{ posts?: FeedPost[] }>("GET", `/api/accounts/${accountId}/group-feed/${group.id}${fresh ? "?fresh=1" : ""}`);
      feeds.set((f) => ({ ...f, [key]: { status: "done", posts: posts ?? [], at: Date.now() } }));
    } catch (e) { feeds.set((f) => ({ ...f, [key]: { status: "error", error: (e as Error).message } })); }
  };

  return (
    <div className="grid gap-3.5">
      <div className="flex items-center gap-3">
        <Picture src={group.picture} name={group.name} className="size-10" />
        <div><h2 className="m-0 text-base font-semibold">{group.name}</h2><a className="text-primary" href={group.url} target="_blank" rel="noopener noreferrer">Mở trên Facebook</a></div>
        <Button variant="default" size="sm" className="ml-auto" onClick={() => openComposer({ targets: target })}>＋ Đăng vào group</Button>
      </div>
      <AutoCommentBox accountId={accountId} group={group} />
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Bình luận vào một bài</h3>
        <div className="flex gap-2"><Input aria-label="Link bài viết" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Dán link bài viết trong group này" />
          <Button size="sm" onClick={() => FACEBOOK_POST.test(url.trim()) ? openComposer({ kind: "comment", postUrl: url.trim(), targets: target }) : toast("Dán link bài viết Facebook")}>Viết bình luận</Button></div>
      </Card>
      <h3 className="m-0 text-sm font-semibold">Bài viết trong group</h3>
      <div className="flex flex-wrap items-center gap-2"><Button size="sm" disabled={feed?.status === "loading"} onClick={read}>{feed?.status === "done" || feed?.status === "error" ? "Đọc lại" : "Đọc 15 bài mới nhất"}</Button><span className="text-muted-foreground">mở trình duyệt nền, mất khoảng 20–40 giây, không tốn credit</span></div>
      {feed?.status === "loading" && <div className="text-muted-foreground">Đang mở Facebook nền và đọc bài… <b>{Math.round((now - feed.started) / 1000)}s</b> (thường 40–60 giây; có thể chuyển trang khác, kết quả vẫn giữ)</div>}
      {feed?.status === "error" && <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">Đọc bài lỗi: {feed.error}. Bấm "Đọc lại" để thử lần nữa.</div>}
      {feed?.status === "done" && (feed.posts.length ? (
        <div className="grid gap-2.5">
          <p className="m-0 text-muted-foreground">{feed.posts.length} bài · đọc lúc {timeOfDay(feed.at)}</p>
          {feed.posts.map((p, i) => <FeedPostCard key={i} post={p} accountId={accountId} onReply={() => openComposer({ kind: "comment", postUrl: p.url, targets: target })} />)}
        </div>
      ) : <p className="m-0 text-muted-foreground">Không đọc được bài nào. Có thể nhóm cần duyệt thành viên, tài khoản chưa vào nhóm, hoặc phiên Facebook đã hết (đăng nhập lại kênh trong app).</p>)}
      <h3 className="m-0 text-sm font-semibold">Đã lên lịch cho group này <span className="font-normal text-muted-foreground">{scheduled.length}</span></h3>
      <div className="grid gap-1">{scheduled.length ? scheduled.map((p) => <PostChip key={p.id} post={p} onOpen={(postId) => openComposer({ postId })} />) : <p className="m-0 text-muted-foreground">Chưa có bài hay bình luận nào.</p>}</div>
    </div>
  );
}

function FeedPostCard({ post: p, accountId, onReply }: { post: FeedPost; accountId: string; onReply: () => void }) {
  const [comments, setComments] = useState<{ author: string; text: string; reply?: boolean; img?: string }[] | { error: string } | "loading" | null>(null);
  const load = async () => {
    setComments("loading");
    try { setComments((await api<{ comments: { author: string; text: string; reply?: boolean; img?: string }[] }>("GET", `/api/accounts/${accountId}/post-comments?url=${encodeURIComponent(p.url)}`)).comments); }
    catch (e) { setComments({ error: (e as Error).message }); }
  };
  return (
    <Card className="grid gap-1.5">
      <div><b>{p.author || "Ẩn danh"}</b> <a className="text-muted-foreground" href={p.url} target="_blank" rel="noopener noreferrer">mở bài</a></div>
      <div className="whitespace-pre-wrap break-words">{String(p.text || p.imgAlt || "(bài không có chữ)").slice(0, 600)}</div>
      {p.image && <img className="max-h-60 rounded-lg" src={p.image} alt="" referrerPolicy="no-referrer" />}
      <div className="flex gap-1.5"><Button size="sm" disabled={comments === "loading"} onClick={load}>Xem bình luận</Button><Button size="sm" variant="ghost" onClick={onReply}>Bình luận</Button></div>
      {comments === "loading" && <div className="text-muted-foreground">Đang đọc bình luận…</div>}
      {comments && typeof comments === "object" && "error" in comments && <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">{comments.error}</div>}
      {Array.isArray(comments) && (comments.length ? comments.map((m, i) => <div key={i} className={cn("rounded-lg bg-muted px-2.5 py-1.5 text-[13px]", m.reply && "ml-5")}><b>{m.author}</b> {m.text}{m.img && <> <a className="text-primary" href={m.img} target="_blank" rel="noopener noreferrer">[ảnh]</a></>}</div>) : <p className="m-0 text-muted-foreground">Bài chưa có bình luận.</p>)}
    </Card>
  );
}
