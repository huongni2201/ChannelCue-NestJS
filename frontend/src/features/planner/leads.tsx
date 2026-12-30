import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { dateTime, fullDate } from "@/shared/lib/time";

interface Lead { id: string; at: string; author?: string; phones?: string[]; postUrl?: string; text?: string; intent?: string; source?: string; scanId?: string; accountId?: string; status: string }
interface Scan { at: string; source?: string; accountId?: string; groupId?: string; scanned?: number; found?: number; newLeads?: number; status?: string; error?: string }
interface Data { leads: Lead[]; scans: Scan[]; accounts: { id: string; label: string; platform: string }[]; ext: { customOps?: number } | null }

const STATUS: [string, string][] = [["new", "mới"], ["contacted", "đã liên hệ"], ["saved", "đã lưu"], ["ignored", "bỏ qua"]];
// Màn “Cần trả lời” dùng chung danh sách khách và có thêm hai trạng thái này.
const OTHER_STATUS: Record<string, string> = { sent: "đã trả lời", skipped: "bỏ qua" };
const INTENT: Record<string, string> = { buyer: "người mua", seller: "người bán", unknown: "—" };
const sourceOf = (l: Lead) => /^(desktop|extension)/.test(l.source || "") ? "trong app" : l.scanId && l.accountId ? "trình duyệt" : l.source || "—";
const muted = <span className="text-muted-foreground">—</span>;

/** Group Facebook lead hunting: scan a group for keywords/phones, keep leads, export CSV. */
export function HuntTab() {

  const read = useCallback(async (signal: AbortSignal) => {
    const [leads, scans, accounts, ext] = await Promise.all([
      get<Lead[]>("/api/leads", signal), get<Scan[]>("/api/lead-scans", signal),
      get<Data["accounts"]>("/api/accounts", signal), get<Data["ext"]>("/api/browser/status", signal).catch(() => null),
    ]);
    return { leads, scans, accounts, ext };
  }, []);
  const { data, error, reload: load } = useRemote(read);
  const groupNames = useGroupNames(data?.accounts.find((a) => a.platform === "facebook")?.id);
  if (!data) return <p role="status">{error ?? "Đang tải…"} {error && <Button onClick={load}>Thử lại</Button>}</p>;

  const { leads, scans, ext } = data;
  const fb = data.accounts.filter((a) => a.platform === "facebook");
  const withPhone = leads.filter((l) => l.phones?.length).length;

  return (
    <div className="grid gap-3.5">
      <Card className="grid gap-2.5">
        <h3 className="m-0 text-sm font-semibold">Săn khách trong nhóm Facebook</h3>
        <p className="m-0 text-muted-foreground">Quét bài trong nhóm theo từ khoá, bắt số điện thoại Việt Nam, lưu khách và xuất CSV. Quét chạy bằng hồ sơ trình duyệt của tài khoản. Quét tự động, quét bình luận và úp bài nằm ở Tìm khách › Săn nhóm.</p>
        <ScanForm fb={fb} onDone={() => setTimeout(load, 600)} />
        <div className="flex flex-wrap gap-4 text-muted-foreground">
          <span>Khách: <b className="text-foreground">{leads.length}</b></span><span>Có SĐT: <b className="text-foreground">{withPhone}</b></span>
          <span>Từ quét trong app: <b className="text-foreground">{leads.filter((l) => sourceOf(l) === "trong app").length}</b></span><span>Lượt quét: <b className="text-foreground">{scans.length}</b></span>
          {ext && <span>Thao tác đã ghi: <b className="text-foreground">{ext.customOps}</b></span>}
        </div>
      </Card>
      <Card className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Khách tìm được ({leads.length}) <a href="/api/leads/export.csv" className="ml-2 inline-flex items-center gap-1 text-sm text-primary"><Icon name="download" size={14} />CSV</a></h3>
        {leads.length >= 300 && <p className="m-0 text-muted-foreground">Màn hình chỉ hiện 300 khách mới nhất; tệp CSV có đủ.</p>}
        <Table className="min-w-[860px]">
          <thead><tr><Th>Ngày</Th><Th>Tác giả</Th><Th>SĐT</Th><Th>Nội dung</Th><Th>Ý định</Th><Th>Nguồn</Th><Th>Trạng thái</Th><Th /></tr></thead>
          <tbody>
            {leads.map((l) => <LeadRow key={l.id} lead={l} onDeleted={load} />)}
            {!leads.length && <tr><Td colSpan={8} className="text-muted-foreground">Chưa có khách nào. Quét một nhóm để bắt đầu.</Td></tr>}
          </tbody>
        </Table>
      </Card>
      {scans.length > 0 && (
        <Card className="grid gap-2">
          <h3 className="m-0 text-sm font-semibold">Lịch sử quét ({scans.length})</h3>
          <Table className="min-w-[640px]">
            <thead><tr><Th>Lúc</Th><Th>Nguồn</Th><Th>Nhóm</Th><Th>Đã quét</Th><Th>Khớp</Th><Th>Khách mới</Th><Th>Trạng thái</Th></tr></thead>
            <tbody>{scans.slice(0, 20).map((s, i) => (
              <tr key={i}>
                <Td className="text-muted-foreground">{dateTime(s.at)}</Td><Td className="text-muted-foreground">{s.source || (s.accountId ? "trình duyệt" : "—")}</Td>
                <Td className="text-muted-foreground">{groupNames[s.groupId ?? ""] || s.groupId || "—"}</Td><Td>{s.scanned ?? "—"}</Td><Td>{s.found ?? "—"}</Td><Td>{s.newLeads ?? "—"}</Td>
                <Td className="text-muted-foreground">{s.status}{s.error ? ` · ${s.error.slice(0, 60)}` : ""}</Td>
              </tr>
            ))}</tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

/** Group id → name for the history table (cached group list of the first Facebook account). */
function useGroupNames(accountId?: string) {
  const read = useCallback(async (signal: AbortSignal) => {
    if (!accountId) return {};
    const r = await get<{ groups?: { id: string; name: string }[] }>("/api/accounts/" + encodeURIComponent(accountId) + "/groups?cached=1", signal);
    return Object.fromEntries((r.groups ?? []).map(g => [g.id, g.name]));
  }, [accountId]);
  return useRemote(read).data ?? {};
}

function LeadRow({ lead: l, onDeleted }: { lead: Lead; onDeleted: () => Promise<void> }) {
  const [status, setStatus] = useState(l.status);
  const change = async (v: string) => { setStatus(v); try { await api("PATCH", `/api/leads/${l.id}`, { status: v }); } catch (e) { toast((e as Error).message); setStatus(l.status); } };
  return (
    <tr>
      <Td className="text-muted-foreground">{fullDate(l.at)}</Td>
      <Td>{l.author || muted}</Td>
      <Td>{l.phones?.length ? l.phones.map((p) => <a key={p} className="mr-1 text-primary" href={`tel:${p}`}>{p}</a>) : muted}</Td>
      <Td className="max-w-[360px] break-words">{l.postUrl && <><a className="text-primary" href={l.postUrl} target="_blank" rel="noopener noreferrer">↗</a>{" "}</>}{(l.text || "").slice(0, 120)}</Td>
      <Td className="text-muted-foreground">{INTENT[l.intent ?? ""] || "—"}</Td><Td className="text-muted-foreground">{sourceOf(l)}</Td>
      <Td><Select className="w-auto" aria-label="Trạng thái khách" value={status} onChange={(e) => change(e.target.value)}>{OTHER_STATUS[status] && <option value={status}>{OTHER_STATUS[status]}</option>}{STATUS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Td>
      <Td><Button size="icon" aria-label={`Xoá ${l.author || "khách"}`} onClick={async () => { if (confirm("Xoá khách này?")) { try { await api("DELETE", `/api/leads/${l.id}`); await onDeleted(); } catch (e) { toast((e as Error).message); } } }}><Icon name="trash" size={16} /></Button></Td>
    </tr>
  );
}

function ScanForm({ fb, onDone }: { fb: { id: string; label: string }[]; onDone: () => void }) {
  const [accountId, setAccountId] = useState(fb[0]?.id ?? "");
  const [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);
  const [groupError, setGroupError] = useState("");
  const [choice, setChoice] = useState("");
  const [link, setLink] = useState("");
  const [keywords, setKeywords] = useState("");
  const [readComments, setReadComments] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Lượt đọc thật gắn với đúng tài khoản đã bấm: đổi tài khoản không tự quét tiếp.
  const [asked, setAsked] = useState({ id: "", n: 0 });
  const nonce = asked.id === accountId ? asked.n : 0;
  const refresh = () => setAsked({ id: accountId ?? "", n: nonce + 1 });

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    setGroups(null); setGroupError("");
    (async () => {
      try {
        const base = `/api/accounts/${accountId}/groups`;
        type R = { groups: { id: string; name: string }[]; at?: number };
        let r = await api<R>("GET", `${base}${nonce ? "" : "?cached=1"}`);
        if (live) setGroups(r.groups);
      } catch (e) { if (live) { setGroups([]); setGroupError((e as Error).message); } }
    })();
    return () => { live = false; };
  }, [accountId, nonce]);

  const scan = async () => {
    const raw = choice === "__other" ? link.trim() : choice;
    const groupId = (raw.match(/groups\/([^/?#]+)/) || [])[1] || raw;
    if (!groupId || groupId.startsWith("__")) return setMessage("Chọn một nhóm trong danh sách (hoặc chọn Nhóm khác rồi dán link).");
    setBusy(true); setMessage("Đang quét… (mở Chrome headless, có thể mất 1-2 phút)");
    try {
      const r = await api<{ scanned: number; found: number; newLeads: number }>("POST", "/api/lead-scans", { accountId, groupId, keywords: keywords.split(",").map((s) => s.trim()).filter(Boolean), readComments, limit: 15 });
      setMessage(`Xong: quét ${r.scanned} bài, khớp ${r.found}, khách mới ${r.newLeads}.`); setBusy(false); onDone();
    } catch (e) {
      const m = (e as Error).message;
      setMessage("Lỗi: " + (/failed to fetch/i.test(m) ? "mất kết nối tới app local (app vừa khởi động lại hoặc đã tắt). Đợi vài giây rồi bấm quét lại." : m));
      setBusy(false);
    }
  };
  if (!fb.length) return <div className="text-muted-foreground">Chưa có tài khoản Facebook</div>;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" aria-label="Tài khoản quét" value={accountId} onChange={(e) => { setAccountId(e.target.value); setChoice(""); }}>{fb.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select>
        <Select className="min-w-[200px] max-w-[320px] flex-1" aria-label="Nhóm cần quét" value={choice} onChange={(e) => { if (e.target.value === "__reload") return refresh(); setChoice(e.target.value); }}>
          <option value="">{groups ? (groupError ? `Lỗi tải nhóm: ${groupError}` : groups.length ? `— Chọn nhóm (${groups.length}) —` : "Chưa đọc nhóm: chọn ↻ Tải lại danh sách nhóm") : "Đang tải nhóm…"}</option>
          {groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          <option value="__other">Nhóm khác (dán link)…</option><option value="__reload">{groupError ? "↻ Thử lại" : "↻ Tải lại danh sách nhóm"}</option>
        </Select>
        {choice === "__other" && <Input className="w-56" aria-label="Link nhóm" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Dán link nhóm" />}
        <Input className="min-w-[200px] flex-1" aria-label="Từ khoá" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="Từ khoá, cách nhau dấu phẩy (vd: cần, mua, tìm)" />
        <Checkbox checked={readComments} onChange={(e) => setReadComments(e.target.checked)}>đọc bình luận</Checkbox>
        <Button variant="default" disabled={busy} onClick={scan}>Quét nhóm</Button>
      </div>
      {message && <div className="mt-1.5 text-muted-foreground">{message}</div>}
    </div>
  );
}
