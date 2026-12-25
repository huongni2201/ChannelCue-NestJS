import { useEffect, useState, useRef } from "react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import { accountSelect, act, Empty, Seg, fmt, lines, usePolled } from "./shared";

type Action = "feed" | "comments" | "groups" | "bump";
const LABEL: Record<Action, string> = { feed: "Quét nhóm lấy khách", comments: "Quét bình luận bài", groups: "Lấy nhóm đã tham gia", bump: "Úp bài" };
const STATUS: Record<string, [string, string]> = { pending: ["bg-muted text-muted-foreground", "chờ tới lượt"], dispatched: ["bg-warning-soft text-warning", "đang chạy"], done: ["bg-primary-soft text-success", "xong"], failed: ["bg-destructive-soft text-destructive", "lỗi"] };
interface RunTask { action: Action; status: string; createdAt: string; options?: { url?: string; groupId?: string }; result?: Record<string, any> }
interface RunData { tasks?: RunTask[]; limits?: Record<string, number>; usage?: Record<string, Record<string, number>> }
interface AutoScanConfig { enabled: boolean; accountId: string; groups: string[]; keywords: string[]; everyMinutes: number; maxPosts: number; requirePhone: boolean; lastRunAt?: string | null }

function summary(t: RunTask) {
  const r = t.result ?? {};
  if (t.status !== "done" && t.status !== "failed") return null;
  if (r.ok === false) return <span className="text-destructive">{r.error || "lỗi"}</span>;
  if (t.action === "feed") return `Đọc ${r.scanned ?? 0} bài, giữ ${r.kept ?? 0}, có SĐT ${r.withPhone ?? 0}${r.pushed?.created != null ? ` · thêm ${r.pushed.created} khách` : ""}`;
  if (t.action === "comments") return `Đọc ${r.count ?? 0} bình luận · ${(r.leads || []).length} khách có SĐT`;
  if (t.action === "groups") return `Lấy được ${r.count ?? (r.groups || []).length} nhóm, đã lưu vào danh sách nhóm của tài khoản`;
  if (t.action === "bump") return r.sent ? "Đã bình luận úp bài" : r.reason || r.note || "Không gửi được bình luận";
  return null;
}

function AutoScan({ config, fbs }: { config: AutoScanConfig; fbs: { id: string; label: string }[] }) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [accountId, setAccountId] = useState(config.accountId || fbs[0]?.id || "");
  const [groups, setGroups] = useState(config.groups.join("\n"));
  const [keywords, setKeywords] = useState(config.keywords.join(", "));
  const [everyMinutes, setEveryMinutes] = useState(String(config.everyMinutes));
  const [requirePhone, setRequirePhone] = useState(config.requirePhone);
  const save = () => act(() => api("PATCH", "/api/auto-scan", { enabled, accountId, groups: lines(groups), keywords, everyMinutes, requirePhone }), "Đã lưu lịch quét tự động");

  return (
    <Card className="grid gap-3">
      <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> <b>Quét nhóm tự động</b>
        <span className="text-muted-foreground">chỉ chạy khi app đang mở{config.lastRunAt ? ` · lần gần nhất ${fmt(config.lastRunAt)}` : ""}</span></label>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Link nhóm (mỗi dòng một nhóm, tối đa 20)" className="mt-0 min-w-[260px] flex-1"><Textarea rows={3} value={groups} onChange={(e) => setGroups(e.target.value)} placeholder="https://www.facebook.com/groups/…" /></Field>
        <Field label="Từ khoá giữ lại" className="mt-0 min-w-[200px] flex-1"><Input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="cần mua, báo giá" /></Field>
        <Field label="Cách nhau (phút, tối thiểu 15)" className="mt-0"><Input type="number" min={15} max={1440} className="w-28" value={everyMinutes} onChange={(e) => setEveryMinutes(e.target.value)} /></Field>
        <Field label="Tài khoản" className="mt-0"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accountSelect(fbs)}</Select></Field>
        <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" className="accent-primary" checked={requirePhone} onChange={(e) => setRequirePhone(e.target.checked)} /> Chỉ giữ bài có SĐT</label>
        <Button variant="default" size="sm" onClick={save}>Lưu</Button>
      </div>
    </Card>
  );
}

// "Chạy trong app": giao việc cho trình duyệt của app, chạy bằng hồ sơ riêng của tài khoản đã chọn.
export function BrowserRun({ fbs }: { fbs: { id: string; label: string }[] }) {
  const { data, error, reload } = usePolled<RunData>("/api/browser/run", 5_000);
  const [action, setAction] = useState<Action>("feed");
  const auto = usePolled<{ config: AutoScanConfig }>("/api/auto-scan");
  const [picked, setAccountId] = useState("");
  const accountId = picked || fbs[0]?.id || "";
  const [groupChoice, setGroupChoice] = useState("");
  const [groupLink, setGroupLink] = useState("");
  const [keywords, setKeywords] = useState("");
  const [max, setMax] = useState("");
  const [requirePhone, setRequirePhone] = useState(false);
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);

  const groupsCall = useRef(0); // chỉ lượt đọc mới nhất được ghi: phản hồi chậm của tài khoản cũ bị bỏ
  const loadGroups = async (fresh?: boolean) => {
    const call = ++groupsCall.current;
    if (!accountId) return setGroups([]);
    setGroups(null);
    try {
      const base = `/api/accounts/${accountId}/groups`;
      let d = await api<{ groups?: { id: string; name: string }[] }>("GET", `${base}?cached=1`);
      if (fresh || !d.groups?.length) d = await api("GET", base);
      if (call === groupsCall.current) setGroups(d.groups ?? []);
    } catch (e) {
      if (call !== groupsCall.current) return;
      setGroups([]);
      toast(`Không đọc được nhóm: ${(e as Error).message}`);
    }
  };
  useEffect(() => { if (action === "feed") void loadGroups(); }, [action, accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !data) return <Card className="text-destructive">{error}</Card>;
  if (!data) return null;
  if (!fbs.length) return <Empty>Cần thêm một tài khoản Facebook trước.</Empty>;
  const useLink = groupChoice === "__other";
  const used = data.usage?.[accountId];
  const groupValue = () => { if (!useLink) return groupChoice; const m = groupLink.trim().match(/groups\/([^/?#]+)/); return m ? m[1] : groupLink.trim(); };

  const give = async () => {
    if (action === "feed" && !groupValue()) return toast("Chọn một nhóm trước đã");
    const options = action === "feed" ? { groupId: groupValue(), keywords, maxPosts: max || "30", requirePhone } : action === "comments" ? { url, maxComments: max || "60" } : action === "bump" ? { url, message } : {};
    const r = await act(() => api("POST", "/api/browser/run", { action, accountId, options }), "Đã giao việc");
    if (r) await reload();
  };
  const tasks = data.tasks ?? [];

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <b>Chạy trong app</b>
          <span className="text-muted-foreground">Dùng hồ sơ trình duyệt riêng của tài khoản đã chọn. Mỗi tài khoản chạy lần lượt từng việc, có nghỉ giữa hai việc.</span>
          {used && data.limits && <span className="ml-auto text-xs text-muted-foreground">Hôm nay: {used.readPosts}/{data.limits.readPosts} bài · {used.readComments}/{data.limits.readComments} bình luận · {used.bumps}/{data.limits.bumps} lượt úp</span>}
        </div>
        <div><Seg value={action} onChange={(a) => { setAction(a); setMax(""); setUrl(""); }} options={(Object.keys(LABEL) as Action[]).map((k) => [k, LABEL[k]] as [Action, string])} /></div>
        <div className="flex flex-wrap items-end gap-3">
          {action === "feed" && <>
            <Field label="Nhóm" className="mt-0 min-w-[200px] flex-1">
              <Select value={groupChoice} onChange={(e) => { if (e.target.value === "__reload") return void loadGroups(true); setGroupChoice(e.target.value); }}>
                <option value="">{groups ? `— Chọn nhóm (${groups.length}) —` : "đang đọc nhóm…"}</option>
                {groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                <option value="__other">Nhóm khác: dán link…</option><option value="__reload">↻ Tải lại danh sách nhóm</option>
              </Select>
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
          {action === "groups" && <div className="min-w-[200px] flex-1 text-muted-foreground">App mở trang “Nhóm của bạn” và lưu toàn bộ nhóm vào tài khoản đã chọn, để dùng ở Đăng nhóm, Quét bài và Chiến dịch.</div>}
          {action === "bump" && <>
            <Field label="Link bài cần úp" className="mt-0 min-w-[200px] flex-1"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.facebook.com/groups/…/posts/…" /></Field>
            <Field label="Nội dung bình luận (dùng {a|b|c} để mỗi lần một kiểu chữ)" className="mt-0 min-w-[200px] flex-1"><Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="{Up|Lên|Đẩy} bài giúp mình {ạ|nhé}" /></Field>
          </>}
          <Field label="Tài khoản" className="mt-0"><Select value={accountId} onChange={(e) => { setAccountId(e.target.value); setGroupChoice(""); }}>{accountSelect(fbs)}</Select></Field>
          <Button variant="default" size="sm" onClick={give}>Chạy</Button>
        </div>
      </Card>
      {tasks.length ? (
        <Card className="overflow-auto p-0"><Table>
          <thead><tr><Th>Lúc</Th><Th>Việc</Th><Th>Trạng thái</Th><Th>Kết quả</Th></tr></thead>
          <tbody>{tasks.map((t, i) => {
            const [cls, label] = STATUS[t.status === "done" && t.result?.ok === false ? "failed" : t.status] ?? STATUS.pending;
            const target = t.options?.url || t.options?.groupId || "";
            return <tr key={i}><Td className="whitespace-nowrap">{fmt(t.createdAt)}</Td><Td>{LABEL[t.action] || t.action}{target && <div className="max-w-[360px] truncate text-muted-foreground">{target}</div>}</Td><Td><span className={cn("rounded-full px-2 py-0.5 text-xs", cls)}>{label}</span></Td><Td>{summary(t)}</Td></tr>;
          })}</tbody>
        </Table></Card>
      ) : <Empty>Chưa giao việc nào.</Empty>}
      {auto.data && <AutoScan config={auto.data.config} fbs={fbs} />}
    </div>
  );
}
