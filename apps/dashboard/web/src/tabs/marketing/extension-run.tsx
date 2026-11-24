import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { accountSelect, act, Empty, Seg, fmt, usePolled } from "./shared";

type Action = "feed" | "comments" | "groups" | "bump";
const LABEL: Record<Action, string> = { feed: "Quét nhóm lấy khách", comments: "Quét bình luận bài", groups: "Lấy nhóm đã tham gia", bump: "Úp bài" };
const STATUS: Record<string, [string, string]> = { pending: ["bg-muted text-muted-foreground", "chờ extension"], dispatched: ["bg-warning-soft text-warning", "đang chạy"], done: ["bg-primary-soft text-success", "xong"], failed: ["bg-destructive-soft text-destructive", "lỗi"] };
interface ExtTask { action: Action; status: string; createdAt: string; options?: { url?: string; groupId?: string }; result?: Record<string, any> }
interface ExtData { connection?: { connected?: boolean }; tasks?: ExtTask[] }

function summary(t: ExtTask) {
  const r = t.result ?? {};
  if (t.status !== "done" && t.status !== "failed") return null;
  if (r.ok === false) return <span className="text-destructive">{r.error || "lỗi"}</span>;
  if (t.action === "feed") return `Đọc ${r.scanned ?? 0} bài, giữ ${r.kept ?? 0}, có SĐT ${r.withPhone ?? 0}${r.pushed?.created != null ? ` · thêm ${r.pushed.created} khách` : ""}`;
  if (t.action === "comments") return `Đọc ${r.count ?? 0} bình luận · ${(r.leads || []).length} khách có SĐT`;
  if (t.action === "groups") return `Lấy được ${r.count ?? (r.groups || []).length} nhóm, đã lưu vào danh sách nhóm của tài khoản`;
  if (t.action === "bump") return r.sent ? "Đã bình luận úp bài" : r.reason || r.note || "Không gửi được bình luận";
  return null;
}

// "Chạy bằng Chrome": hand a job to the extension, which acts inside the user's logged-in Facebook session.
export function ExtensionRun({ fbs }: { fbs: { id: string; label: string }[] }) {
  const { data, error, reload } = usePolled<ExtData>("/api/extension/run");
  const [action, setAction] = useState<Action>("feed");
  const [accountId, setAccountId] = useState(fbs[0]?.id ?? "");
  const [groupChoice, setGroupChoice] = useState("");
  const [groupLink, setGroupLink] = useState("");
  const [keywords, setKeywords] = useState("");
  const [max, setMax] = useState("");
  const [requirePhone, setRequirePhone] = useState(false);
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);

  const loadGroups = async (fresh?: boolean) => {
    if (!accountId) return setGroups([]);
    setGroups(null);
    try {
      const base = `/api/accounts/${accountId}/groups`;
      let d = await api<{ groups?: { id: string; name: string }[] }>("GET", `${base}?cached=1`);
      if (fresh || !d.groups?.length) d = await api("GET", base);
      setGroups(d.groups ?? []);
    } catch { setGroups([]); }
  };
  useEffect(() => { if (action === "feed") void loadGroups(); }, [action, accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !data) return <Card className="text-destructive">{error}</Card>;
  if (!data) return null;
  const connected = !!data.connection?.connected;
  const useLink = groupChoice === "__other" || (!accountId && action === "feed");
  const groupValue = () => { if (!useLink) return groupChoice; const m = groupLink.trim().match(/groups\/([^/?#]+)/); return m ? m[1] : groupLink.trim(); };

  const give = async () => {
    if (action === "feed" && !groupValue()) return toast("Chọn một nhóm trước đã");
    const options = action === "feed" ? { groupId: groupValue(), keywords, maxPosts: max || "30", requirePhone } : action === "comments" ? { url, maxComments: max || "60" } : action === "bump" ? { url, message } : {};
    const r = await act(() => api<{ note?: string }>("POST", "/api/extension/run", { action, accountId: accountId || null, options }));
    if (r) { toast(r.note || "Đã giao cho extension"); await reload(); }
  };
  const tasks = data.tasks ?? [];

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <b>Extension trên Chrome</b>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs", connected ? "bg-primary-soft text-success" : "bg-destructive-soft text-destructive")}>{connected ? "đang kết nối" : "chưa kết nối"}</span>
          <span className="text-muted-foreground">{connected ? "Việc chạy ngay trong Chrome, bằng tài khoản Facebook đang đăng nhập ở đó." : "Mở Chrome có cài tiện ích tương thích với ChannelCue và đăng nhập Facebook. Việc giao lúc này sẽ chờ tối đa 30 phút."}</span>
        </div>
        <div><Seg value={action} onChange={(a) => { setAction(a); setMax(""); setUrl(""); }} options={(Object.keys(LABEL) as Action[]).map((k) => [k, LABEL[k]] as [Action, string])} /></div>
        <div className="flex flex-wrap items-end gap-3">
          {action === "feed" && <>
            <Field label="Nhóm" className="mt-0 min-w-[200px] flex-1">
              {useLink && !accountId ? null : (
                <Select value={groupChoice} onChange={(e) => { if (e.target.value === "__reload") return void loadGroups(true); setGroupChoice(e.target.value); }}>
                  <option value="">{groups ? `— Chọn nhóm (${groups.length}) —` : "đang đọc nhóm…"}</option>
                  {groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  <option value="__other">Nhóm khác: dán link…</option><option value="__reload">↻ Tải lại danh sách nhóm</option>
                </Select>
              )}
              {useLink && <Input className="mt-1" value={groupLink} onChange={(e) => setGroupLink(e.target.value)} placeholder="Dán link nhóm" />}
            </Field>
            <Field label="Từ khoá giữ lại (cách nhau dấu phẩy, bỏ trống = lấy hết)" className="mt-0 min-w-[200px] flex-1"><Input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="cần mua, báo giá" /></Field>
            <Field label="Số bài" className="mt-0"><Input type="number" min={5} max={100} className="w-24" value={max || "30"} onChange={(e) => setMax(e.target.value)} /></Field>
            <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" className="accent-primary" checked={requirePhone} onChange={(e) => setRequirePhone(e.target.checked)} /> Chỉ giữ bài có SĐT</label>
          </>}
          {action === "comments" && <>
            <Field label="Link bài viết" className="mt-0 min-w-[200px] flex-1"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.facebook.com/…/posts/…" /></Field>
            <Field label="Số bình luận" className="mt-0"><Input type="number" min={10} max={300} className="w-24" value={max || "60"} onChange={(e) => setMax(e.target.value)} /></Field>
          </>}
          {action === "groups" && <div className="min-w-[200px] flex-1 text-muted-foreground">Extension mở trang “Nhóm của bạn” trên Chrome và lưu toàn bộ nhóm vào tài khoản đã chọn, để dùng ở Đăng nhóm, Quét bài và Chiến dịch.</div>}
          {action === "bump" && <>
            <Field label="Link bài cần úp" className="mt-0 min-w-[200px] flex-1"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.facebook.com/groups/…/posts/…" /></Field>
            <Field label="Nội dung bình luận (dùng {a|b|c} để mỗi lần một kiểu chữ)" className="mt-0 min-w-[200px] flex-1"><Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="{Up|Lên|Đẩy} bài giúp mình {ạ|nhé}" /></Field>
          </>}
          {fbs.length > 0 && <Field label={`Tài khoản ${action === "groups" ? "lưu nhóm" : "(ghi chú)"}`} className="mt-0"><Select value={accountId} onChange={(e) => { setAccountId(e.target.value); setGroupChoice(""); }}>{accountSelect(fbs)}</Select></Field>}
          <Button variant="default" size="sm" onClick={give}>Giao cho extension</Button>
        </div>
      </Card>
      {tasks.length ? (
        <Card className="overflow-auto p-0"><Table>
          <thead><tr><Th>Lúc</Th><Th>Việc</Th><Th>Trạng thái</Th><Th>Kết quả</Th></tr></thead>
          <tbody>{tasks.map((t, i) => {
            const [cls, label] = STATUS[t.status] ?? STATUS.pending;
            const target = t.options?.url || t.options?.groupId || "";
            return <tr key={i}><Td className="whitespace-nowrap">{fmt(t.createdAt)}</Td><Td>{LABEL[t.action] || t.action}{target && <div className="max-w-[360px] truncate text-muted-foreground">{target}</div>}</Td><Td><span className={cn("rounded-full px-2 py-0.5 text-xs", cls)}>{label}</span></Td><Td>{summary(t)}</Td></tr>;
          })}</tbody>
        </Table></Card>
      ) : <Empty>Chưa giao việc nào cho extension.</Empty>}
    </div>
  );
}
