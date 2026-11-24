import { navigateTo } from "@/lib/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { act, ConfirmDelete, Empty, LoadError, Stats, StatusPill, TopLine, accountSelect, fmt, lines, useAccountName, useFbAccounts, usePolled } from "./shared";

interface Radar {
  id: string; name: string; accountId: string; posts: { url: string; title?: string }[]; sources?: string[]; latestN?: number; actAs?: string; product: string;
  intervalMin: number; minScore: number; model?: string; active: boolean; lastRunAt?: string; seenCount: number; leadsNew: number; history?: { error?: string; note?: string; credits?: number }[];
}
type Draft = Omit<Radar, "id" | "seenCount" | "leadsNew" | "lastRunAt"> & { id?: string };

export function RadarTab() {
  const { data: list, error, reload } = usePolled<Radar[]>("/api/mk/radars");
  const [editing, setEditing] = useState<Radar | "new" | null>(null);
  const accountName = useAccountName();
  const fbs = useFbAccounts();
  if (error && !list) return <LoadError message={error} />;
  if (!list) return null;

  const active = list.filter((r) => r.active).length;
  const posts = list.reduce((n, r) => n + r.posts.length, 0);
  const fresh = list.reduce((n, r) => n + r.leadsNew, 0);
  const open = (r: Radar | "new") => (fbs.length ? setEditing(r) : toast("Cần thêm một tài khoản Facebook trước"));
  return (
    <div className="grid gap-3.5">
      <TopLine desc="Theo dõi bình luận dưới bài của bạn. AI đọc bình luận mới, tách người hỏi mua thật khỏi người chào hàng chéo, viết sẵn câu trả lời. Mỗi lượt quét tốn credit AI theo số bình luận mới."><Button variant="default" size="sm" onClick={() => open("new")}>＋ Theo dõi bài mới</Button></TopLine>
      <Stats items={[["Radar đang bật", active, active ? "info" : ""], ["Bài đang theo dõi", posts], ["Khách mới chưa xử lý", fresh, fresh ? "warn" : ""]]} />
      {list.length ? list.map((r) => {
        const last = r.history?.[0];
        return (
          <Card key={r.id} className="grid gap-2.5">
            <header className="flex items-center gap-3">
              <div><h3 className="m-0 text-[13.5px] font-semibold">{r.name}</h3>
                <div className="text-muted-foreground">{accountName(r.accountId)} · {r.sources?.length ? `${r.sources.length} trang (tự lấy ${r.latestN || 5} bài mới) · ` : ""}{r.posts.length} bài · quét mỗi {r.intervalMin} phút · điểm từ {r.minScore}</div></div>
              <StatusPill on={r.active} onLabel="Đang bật" offLabel="Đang tắt" />
            </header>
            <div className="flex flex-wrap gap-x-4 text-[13px] text-muted-foreground"><span>Lần quét cuối <b className="text-foreground">{fmt(r.lastRunAt)}</b></span><span>Đã đọc <b className="text-foreground">{r.seenCount}</b> bình luận</span><span>Khách mới <b className="text-foreground">{r.leadsNew}</b></span></div>
            {last && <div className="text-muted-foreground">{last.error || last.note}{last.credits ? ` · ${last.credits} credit` : ""}</div>}
            <div className="flex flex-wrap gap-x-3 text-[13px]">
              {r.posts.slice(0, 4).map((p) => <a key={p.url} className="text-primary" href={p.url} target="_blank" rel="noopener noreferrer">{p.title || p.url.replace(/^https?:\/\/(www\.)?facebook\.com\//, "").slice(0, 60)}</a>)}
              {r.posts.length > 4 && <span className="text-muted-foreground">+{r.posts.length - 4} bài</span>}
            </div>
            <footer className="flex flex-wrap gap-1.5">
              <Button size="sm" onClick={async () => { await act(() => api("POST", "/api/mk/radars", { ...r, active: !r.active })); await reload(); }}>{r.active ? "Tắt" : "Bật"}</Button>
              <Button size="sm" onClick={async () => { await act(() => api("POST", `/api/mk/radars/${r.id}/run`), "Đang quét ngầm, xong sẽ hiện ở Khách tiềm năng"); await reload(); }}>Quét ngay</Button>
              {!!r.leadsNew && <Button size="sm" variant="default" onClick={() => navigateTo("mk-leads")}>Xem {r.leadsNew} khách</Button>}
              <Button size="sm" variant="ghost" onClick={() => open(r)}>Sửa</Button>
              <ConfirmDelete onConfirm={async () => { await act(() => api("DELETE", `/api/mk/radars/${r.id}`), "Đã xoá"); await reload(); }} />
            </footer>
          </Card>
        );
      }) : <Empty>Chưa theo dõi bài nào. Dán link bài bạn đã đăng (bài bán hàng, bài livestream…) để AI lọc khách.</Empty>}
      {editing && <Dialog open onClose={() => setEditing(null)}><RadarForm radar={editing === "new" ? undefined : editing} fbs={fbs} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} /></Dialog>}
    </div>
  );
}

function RadarForm({ radar: r, fbs, onClose, onSaved }: { radar?: Radar; fbs: { id: string; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const [v] = useState<Draft>(() => r ?? { name: "", accountId: fbs[0].id, posts: [], product: "", intervalMin: 15, minScore: 60, model: "", active: true });
  const [name, setName] = useState(v.name);
  const [accountId, setAccountId] = useState(v.accountId);
  const [sources, setSources] = useState((v.sources ?? []).join("\n"));
  const [latestN, setLatestN] = useState(v.latestN || 5);
  const [actAs, setActAs] = useState(v.actAs ?? "");
  const [postsText, setPostsText] = useState(v.posts.map((p) => p.url).join("\n"));
  const [product, setProduct] = useState(v.product);
  const [interval, setIntervalMin] = useState(v.intervalMin);
  const [minScore, setMinScore] = useState(v.minScore);
  const [model, setModel] = useState(v.model ?? "");
  const [active, setActive] = useState(v.active);
  const [models, setModels] = useState<string[]>([]);
  const [identities, setIdentities] = useState<{ id: string; name: string; label: string }[]>([{ id: "", name: "", label: "Trang cá nhân" }]);

  useEffect(() => { api<{ models?: string[] }>("GET", "/api/revidapi").then((x) => setModels((x.models ?? []).filter((m) => m !== "codex-auto-review"))).catch(() => {}); }, []);
  useEffect(() => {
    let live = true;
    api<{ profile?: { name?: string }; pages?: { id: string; name: string }[] }>("GET", `/api/accounts/${accountId}/destinations?cached=1`)
      .then((d) => [{ id: "", name: "", label: `${d.profile?.name || "Trang cá nhân"} (cá nhân)` }, ...(d.pages ?? []).map((p) => ({ id: p.id, name: p.name, label: `${p.name} (fanpage)` }))])
      .catch(() => [{ id: "", name: "", label: "Trang cá nhân" }])
      .then((list) => { if (live) setIdentities(list); });
    return () => { live = false; };
  }, [accountId]);

  const save = async () => {
    const old = new Map(v.posts.map((p) => [p.url, p])); // keep titles already fetched for known posts
    const ok = await act(() => api("POST", "/api/mk/radars", { id: r?.id, name, accountId, posts: lines(postsText).map((url) => old.get(url) ?? { url }), sources: lines(sources), latestN, actAs, product, intervalMin: interval, minScore, model, active }), "Đã lưu");
    if (ok) onSaved();
  };
  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">{r ? "Sửa radar" : "Theo dõi bình luận"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tên"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Bài sale tháng 11" /></Field>
        <Field label="Tài khoản đọc"><Select value={accountId} onChange={(e) => { setAccountId(e.target.value); setActAs(""); }}>{accountSelect(fbs)}</Select></Field>
      </div>
      <Field label="Theo dõi bài mới của trang cá nhân / fanpage (mỗi dòng một link trang, tối đa 5)"><Textarea rows={2} className="min-h-0" value={sources} onChange={(e) => setSources(e.target.value)} placeholder={"https://www.facebook.com/ten-fanpage\nhttps://www.facebook.com/profile.php?id=…"} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mỗi lượt lấy bao nhiêu bài mới nhất"><Input type="number" min={1} max={20} value={latestN} onChange={(e) => setLatestN(Number(e.target.value))} /></Field>
        <Field label="Đọc và trả lời dưới tên"><Select value={actAs} onChange={(e) => setActAs(e.target.value)}>{identities.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Field>
      </div>
      <Field label="Hoặc dán link bài cụ thể (bài trong nhóm, trang cá nhân hay fanpage đều được; mỗi dòng một link, tối đa 30)"><Textarea rows={3} className="min-h-0" value={postsText} onChange={(e) => setPostsText(e.target.value)} placeholder={"https://www.facebook.com/groups/…/posts/…\nhttps://www.facebook.com/ten-fanpage/posts/…"} /></Field>
      <Field label="Bạn bán gì? (AI dựa vào đây để biết ai là khách)"><Textarea rows={3} className="min-h-0" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="VD: Máy lọc nước gia đình, giá 3–8 triệu, giao toàn quốc" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Quét lại mỗi (phút, tối thiểu 10)"><Input type="number" min={10} value={interval} onChange={(e) => setIntervalMin(Number(e.target.value))} /></Field>
        <Field label="Chỉ giữ khách có điểm từ"><Input type="number" min={0} max={100} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} /></Field>
      </div>
      <Field label="Model AI"><Select value={model} onChange={(e) => setModel(e.target.value)}><option value="">Theo Trợ lý AI</option>{models.map((m) => <option key={m}>{m}</option>)}</Select></Field>
      <Checkbox className="mt-3" checked={active} onChange={(e) => setActive(e.target.checked)}>Bật tự quét theo lịch</Checkbox>
      <div className="mt-2 text-[13px] text-muted-foreground">Số điện thoại khách để lại chỉ lưu trên máy này. Bình luận có số điện thoại luôn được giữ lại (điểm tối thiểu 70).</div>
      <div className="mt-4 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={onClose}>Huỷ</Button><Button size="sm" variant="default" onClick={save}>Lưu</Button></div>
    </div>
  );
}
