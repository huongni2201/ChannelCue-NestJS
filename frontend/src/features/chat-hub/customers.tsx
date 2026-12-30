import { useCallback, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { useRemote } from "@/shared/lib/use-remote";
import { api, type CustomerFilter } from "./api";
import { useApp } from "./context";
import type { CrmStage, CustomerRow } from "./types";
import { channelName } from "./channels";
import { formatShortTime } from "./format";
import { Dialog } from "@/shared/ui/dialog";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/choice";
import { Button } from "@/shared/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { PageShell } from "./page-shell";
import { TagChips } from "./tag-chip";

const SEARCH_DEBOUNCE_MS = 250;
const STAGES: [CrmStage, string][] = [["new","Khách mới"],["qualified","Đã tư vấn"],["proposal","Báo giá"],["won","Chốt đơn"],["lost","Không thành công"]];

function CrmEditor({ customer, close, done }: { customer: CustomerRow; close: () => void; done: () => Promise<void> }) {
  const [stage, setStage] = useState<CrmStage>(customer.stage ?? "new");
  const [note, setNote] = useState(customer.crmNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // The browser may still force-close on a second Esc, so closing always updates state and errors also toast.
  return <Dialog open busy={saving} onClose={close} label={`CRM ${customer.name || customer.key}`}>
    <h2 className="text-base font-semibold">CRM · {customer.name || customer.key}</h2>
    <Field label="Giai đoạn"><Select value={stage} onChange={e => setStage(e.target.value as CrmStage)}>{STAGES.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</Select></Field>
    <Field label="Ghi chú bán hàng"><Textarea value={note} maxLength={2000} onChange={e => setNote(e.target.value)} /></Field>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="mt-3 flex gap-2"><Button variant="default" disabled={saving} onClick={async () => {
      setSaving(true); setError("");
      try { await api.customers.saveCrm(customer.key, stage, note); await done(); close(); toast("Đã cập nhật CRM"); }
      catch (e) { setError((e as Error).message); toast((e as Error).message); } finally { setSaving(false); }
    }}>Lưu</Button><Button disabled={saving} variant="ghost" onClick={close}>Đóng</Button></div>
  </Dialog>;
}

export function CustomersPage() {
  const { tags, openConversation } = useApp();
  const [search, setSearch] = useState(""), [tagId, setTagId] = useState(""), [withPhone, setWithPhone] = useState(false);
  const [stage, setStage] = useState("");
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const filter: CustomerFilter = { search, tagId, withPhone, stage };
  const load = useCallback(async (signal: AbortSignal) => {
    await new Promise(resolve => setTimeout(resolve, SEARCH_DEBOUNCE_MS));
    signal.throwIfAborted();
    return api.customers.list({ search, tagId, withPhone, stage }, signal);
  }, [search, tagId, withPhone, stage]);
  const { data: customers, error, reload, loading } = useRemote(load);

  return (
    <PageShell wide description="Mỗi người từng nhắn là một dòng. Bot tự ghi tên, SĐT, email, địa chỉ khi khách nhắn; sửa ở ô “Ghi nhớ về khách” trong cuộc chat. Tệp CSV theo đúng bộ lọc đang chọn.">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo giai đoạn">
        {STAGES.map(([id,label]) => <Chip key={id} active={stage === id} onClick={() => setStage(stage === id ? "" : id)}>{label} <b>{customers?.counts?.[id] ?? "—"}</b></Chip>)}
      </div>
      {editing && <CrmEditor customer={editing} close={() => setEditing(null)} done={reload} />}
      {error && <p role="alert">{error} <Button onClick={reload}>Thử lại</Button></p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input className="min-w-[180px] flex-1" placeholder="Tìm tên, SĐT, địa chỉ…" aria-label="Tìm khách" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select className="w-auto" aria-label="Lọc theo thẻ" value={tagId} onChange={(e) => setTagId(e.target.value)}>
          <option value="">Mọi thẻ</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
        </Select>
        <Checkbox className="whitespace-nowrap text-[13px] text-muted-foreground" checked={withPhone} onChange={(e) => setWithPhone(e.target.checked)}>Có SĐT</Checkbox>
        <Button onClick={() => { const link = document.createElement("a"); link.href = api.customers.csvUrl(filter); link.download = "customers.csv"; link.click(); }}><Icon name="download" size={16} />Xuất CSV</Button>
      </div>
      {loading && <p role="status" className="text-sm text-muted-foreground">Đang tải khách hàng…</p>}
      {customers && <p className="my-2 text-[13px] text-muted-foreground">{customers.total} khách{customers.total > customers.customers.length ? ` · hiện ${customers.customers.length} người gần nhất, Xuất CSV lấy đủ` : ""}</p>}
      <Card className="overflow-x-auto p-0">
        <Table>
          <thead><tr><Th>Tên</Th><Th>Giai đoạn</Th><Th>Ghi chú</Th><Th>SĐT</Th><Th>Email</Th><Th>Địa chỉ</Th><Th>Thẻ</Th><Th>Kênh</Th><Th className="whitespace-nowrap">Nhắn lần cuối</Th></tr></thead>
          <tbody>
            {customers?.customers.map((customer) => (
              <tr key={customer.key} title={customer.hasConversation ? "Mở cuộc chat" : undefined} className={customer.hasConversation ? "cursor-pointer hover:bg-primary-soft" : ""} onClick={() => customer.hasConversation && openConversation(customer.key)}>
                <Td className="min-w-[140px]">{customer.hasConversation
                  ? <button type="button" className="cursor-pointer text-left underline-offset-2 hover:underline" onClick={e => { e.stopPropagation(); openConversation(customer.key); }}>{customer.name || "—"}</button>
                  : customer.name || "—"}</Td><Td><Button size="sm" variant="outline" onClick={e => { e.stopPropagation(); setEditing(customer); }}>{STAGES.find(([id]) => id === (customer.stage ?? "new"))?.[1]}</Button></Td><Td className="max-w-48 truncate" title={customer.crmNote}>{customer.crmNote || "—"}</Td><Td className="whitespace-nowrap">{customer.memory["SĐT"] || "—"}</Td><Td>{customer.memory["Email"] || "—"}</Td>
                <Td>{customer.memory["Địa chỉ"] || "—"}</Td>
                <Td><TagChips ids={customer.tags} tags={tags} /></Td>
                <Td>{channelName(customer.channel)}</Td><Td className="whitespace-nowrap tabular-nums">{formatShortTime(customer.updatedAt)}</Td>
              </tr>
            ))}
            {customers && !customers.customers.length && <tr><Td colSpan={9} className="text-[13px] text-muted-foreground">Chưa có khách khớp bộ lọc.</Td></tr>}
          </tbody>
        </Table>
      </Card>
    </PageShell>
  );
}
