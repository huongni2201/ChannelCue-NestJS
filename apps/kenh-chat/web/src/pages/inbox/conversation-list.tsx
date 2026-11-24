import { useApp } from "@/app-context";
import { Input, Select } from "@/components/ui/input";
import { TagChips } from "@/components/tag-chip";
import { conversationName, formatShortTime, staffName } from "@/lib/format";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ConversationAvatar } from "./avatar";
import { FILTERS, parseTagIds, type FilterId } from "./constants";
import { WaitingLabel } from "./waiting-label";

interface Props {
  conversations: Conversation[];
  /** Total before filtering; used to choose the empty-state message. */
  totalCount: number;
  search: string; onSearch: (value: string) => void;
  filter: FilterId; onFilter: (id: FilterId) => void;
  tagFilter: string; onTagFilter: (tagId: string) => void;
  selectedKey: string | null; onSelect: (key: string) => void;
  hiddenOnMobile: boolean;
}

export function ConversationList({ conversations, totalCount, search, onSearch, filter, onFilter, tagFilter, onTagFilter, selectedKey, onSelect, hiddenOnMobile }: Props) {
  const { viewer, staff, tags, bell } = useApp();
  const pill = (active: boolean) => cn("rounded-full border px-2.5 py-0.5 text-[13px]", active && "border-primary bg-primary-soft font-semibold text-primary");

  return (
    <div className={cn("flex min-h-0 flex-col border-r bg-card", hiddenOnMobile && "max-md:hidden")}>
      <div className="px-3.5 pb-2.5 pt-4">
        <h1 className="text-[21px] font-bold tracking-tight">Hộp thư</h1>
        <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Tìm tên khách hoặc nội dung…" aria-label="Tìm cuộc chat" />
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc">
          {FILTERS.filter((f) => !f.staffOnly || viewer.vai === "nv").map((f) =>
            <button key={f.id} aria-pressed={filter === f.id} onClick={() => onFilter(f.id)} className={pill(filter === f.id)}>{f.label}</button>)}
          <Select value={tagFilter} onChange={(e) => onTagFilter(e.target.value)} aria-label="Lọc theo thẻ" className="w-auto rounded-full px-1.5 py-0.5 text-[13px]">
            <option value="">Mọi thẻ</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </Select>
          <button aria-pressed={bell.enabled} onClick={bell.toggle} title="Kêu một tiếng khi có tin khách mới" className={pill(bell.enabled)}>🔔 Báo tin</button>
        </div>
      </div>
      <ul className="m-0 flex-1 list-none overflow-auto p-0">
        {conversations.map((c) => (
          <li key={c.key}>
            <button onClick={() => onSelect(c.key)} aria-current={c.key === selectedKey}
              className={cn("grid w-full grid-cols-[38px_1fr_auto] items-center gap-2.5 border-b px-3.5 py-[11px] text-left hover:bg-background", c.key === selectedKey && "bg-primary-soft")}>
              <ConversationAvatar conversation={c} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{conversationName(c)}</div>
                <TagChips ids={parseTagIds(c.tags)} tags={tags} className="mt-0.5" />
                <div className={cn("truncate text-[13px]", c.unread_count ? "font-semibold" : "text-muted-foreground")}>{c.humanActive ? "✋ " : ""}{c.last_message}</div>
                {c.assignee && viewer.vai === "chu" && <div className="text-[11px] text-muted-foreground">👤 {staffName(staff, c.assignee)}</div>}
              </div>
              <div className="text-right text-[11px] tabular-nums text-muted-foreground">
                <WaitingLabel conversation={c} />{formatShortTime(c.updated_at)}
                {c.unread_count > 0 && <><br /><b className="mt-1 inline-block rounded-full bg-destructive px-1.5 text-white">{c.unread_count}</b></>}
              </div>
            </button>
          </li>
        ))}
        {!conversations.length && <li className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
          {totalCount ? "Không có cuộc nào khớp bộ lọc." : "Chưa có tin nhắn. Kết nối kênh ở mục Kết nối, khách nhắn là thấy ở đây."}</li>}
      </ul>
    </div>
  );
}
