import { useApp } from "../context";
import { Chip } from "@/shared/ui/choice";
import { Icon } from "@/shared/ui/icons";
import { Input, Select } from "@/shared/ui/input";
import { TagChips } from "../tag-chip";
import { conversationName, formatShortTime, staffName } from "../format";
import type { Conversation } from "../types";
import { cn } from "@/shared/lib/utils";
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
  onMore?: () => void;
  loading?: boolean; error?: string;
}

export function ConversationList({ conversations, totalCount, search, onSearch, filter, onFilter, tagFilter, onTagFilter, selectedKey, onSelect, hiddenOnMobile, onMore, loading, error }: Props) {
  const { staff, tags, bell, status } = useApp();

  return (
    <div className={cn("flex min-h-0 flex-col border-r bg-card", hiddenOnMobile && "max-md:hidden")}>
      <div className="px-3.5 pb-2.5 pt-4">
        <h1 className="mb-2 text-[19px] font-bold tracking-tight">Hộp thư</h1>
        {!status.config.enabled && <p role="status" className="mb-2 rounded-md bg-muted-soft px-2 py-1 text-[13px] text-muted-foreground">Bot đang tắt — bật ở mục Cách trả lời.</p>}
        <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Tìm tên khách hoặc nội dung…" aria-label="Tìm cuộc chat" />
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc">
          {FILTERS.map((f) =>
            <Chip key={f.id} active={filter === f.id} onClick={() => onFilter(f.id)}>{f.label}</Chip>)}
          <Select value={tagFilter} onChange={(e) => onTagFilter(e.target.value)} aria-label="Lọc theo thẻ" className="min-h-8 w-auto rounded-full px-2.5 py-1 text-[13px]">
            <option value="">Mọi thẻ</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </Select>
          <Chip active={bell.enabled} onClick={bell.toggle} title="Kêu một tiếng khi có tin khách mới"><Icon name="bell" size={13} />Báo tin</Chip>
        </div>
      </div>
      <ul className="m-0 flex-1 list-none overflow-auto p-0">
        {conversations.map((c) => (
          <li key={c.key}>
            <button onClick={() => onSelect(c.key)} aria-current={c.key === selectedKey}
              className={cn("grid w-full cursor-pointer grid-cols-[38px_1fr_auto] items-center gap-2.5 border-b border-border/80 px-3.5 py-[11px] text-left transition-colors duration-150 hover:bg-muted-soft", c.key === selectedKey && "bg-primary-soft hover:bg-primary-soft")}>
              <ConversationAvatar conversation={c} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{conversationName(c)}</div>
                <TagChips ids={parseTagIds(c.tags)} tags={tags} className="mt-0.5" />
                <div className={cn("flex items-center gap-1 truncate text-[13px]", c.unread_count ? "font-semibold" : "text-muted-foreground")}>
                  {c.humanActive && <Icon name="hand" size={12} className="shrink-0 text-primary" />}
                  <span className="truncate">{c.last_message}</span>
                </div>
                {c.assignee && <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Icon name="user" size={11} />{staffName(staff, c.assignee)}</div>}
              </div>
              <div className="text-right text-[11px] tabular-nums text-muted-foreground">
                <WaitingLabel conversation={c} />{formatShortTime(c.updated_at)}
                {c.unread_count > 0 && <><br /><b className="mt-1 inline-block rounded-full bg-destructive px-1.5 text-white">{c.unread_count}</b></>}
              </div>
            </button>
          </li>
        ))}
        {onMore && <li className="p-2 text-center"><Chip active={false} onClick={onMore}>Xem thêm cuộc cũ</Chip></li>}
        {!conversations.length && <li className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
          {error ? "Không tải được danh sách." : loading ? "Đang tải…" : totalCount || search.trim() ? "Không có cuộc nào khớp." : "Chưa có tin nhắn. Kết nối kênh ở mục Kết nối, khách nhắn là thấy ở đây."}</li>}
      </ul>
    </div>
  );
}
