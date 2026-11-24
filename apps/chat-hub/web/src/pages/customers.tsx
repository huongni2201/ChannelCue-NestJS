import { useEffect, useState } from "react";
import { api, type CustomerFilter } from "@/api/endpoints";
import { useApp } from "@/app-context";
import type { CustomerList } from "@/lib/types";
import { channelName } from "@/lib/channels";
import { formatShortTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { PageShell } from "@/components/page-shell";
import { TagChips } from "@/components/tag-chip";

const SEARCH_DEBOUNCE_MS = 250;

export function CustomersPage() {
  const { tags, openConversation } = useApp();
  const [search, setSearch] = useState(""), [tagId, setTagId] = useState(""), [withPhone, setWithPhone] = useState(false);
  const [customers, setCustomers] = useState<CustomerList | null>(null);
  const filter: CustomerFilter = { search, tagId, withPhone };
  const queryKey = JSON.stringify(filter);

  useEffect(() => {
    const timer = setTimeout(() => { api.customers.list(filter).then(setCustomers).catch((e) => toast(e.message)); }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [queryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell title="Khách hàng" description={<>Mỗi người từng nhắn một dòng. Tên, SĐT, email, địa chỉ do bot tự ghi khi khách nhắn (sửa ở ô "Ghi nhớ về khách" trong cuộc chat). Lọc theo thẻ rồi <b>Xuất CSV</b> để remarketing: gửi Zalo ZNS/SMS theo SĐT, tạo tệp đối tượng quảng cáo Facebook/Google theo SĐT, email.</>}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input className="min-w-[180px] flex-1" placeholder="Tìm tên, SĐT, địa chỉ…" aria-label="Tìm khách" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select className="w-auto" aria-label="Lọc theo thẻ" value={tagId} onChange={(e) => setTagId(e.target.value)}>
          <option value="">Mọi thẻ</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
        </Select>
        <Checkbox className="whitespace-nowrap text-[13px] text-muted-foreground" checked={withPhone} onChange={(e) => setWithPhone(e.target.checked)}>Có SĐT</Checkbox>
        <Button variant="default" onClick={() => { location.href = api.customers.csvUrl(filter); }}>⬇ Xuất CSV</Button>
      </div>
      {customers && <p className="my-2 text-[13px] text-muted-foreground">{customers.total} khách{customers.total > customers.customers.length ? ` · hiện ${customers.customers.length} người gần nhất, Xuất CSV lấy đủ` : ""}</p>}
      <div className="overflow-x-auto">
        <Table>
          <thead><tr><Th>Tên</Th><Th>SĐT</Th><Th>Email</Th><Th>Địa chỉ</Th><Th>Thẻ</Th><Th>Kênh</Th><Th className="tabular-nums">Nhắn lần cuối</Th></tr></thead>
          <tbody>
            {customers?.customers.map((customer) => (
              <tr key={customer.key} title={customer.hasConversation ? "Mở cuộc chat" : undefined} className={customer.hasConversation ? "cursor-pointer hover:bg-primary-soft" : ""} onClick={() => customer.hasConversation && openConversation(customer.key)}>
                <Td className="align-top">{customer.name || "—"}</Td><Td className="whitespace-nowrap align-top">{customer.memory["SĐT"] || ""}</Td><Td className="align-top">{customer.memory["Email"] || ""}</Td>
                <Td className="align-top">{customer.memory["Địa chỉ"] || ""}</Td>
                <Td className="align-top"><TagChips ids={customer.tags} tags={tags} /></Td>
                <Td className="align-top">{channelName(customer.channel)}</Td><Td className="align-top tabular-nums">{formatShortTime(customer.updatedAt)}</Td>
              </tr>
            ))}
            {customers && !customers.customers.length && <tr><Td colSpan={7} className="text-[13px] text-muted-foreground">Chưa có khách khớp bộ lọc.</Td></tr>}
          </tbody>
        </Table>
      </div>
    </PageShell>
  );
}
