import { useApp } from "@/app-context";
import { Input, Select } from "@/components/ui/input";
import { TagChips } from "@/components/tag-chip";
import { channelInfo } from "@/lib/channels";
import { conversationName, formatShortTime, staffName } from "@/lib/format";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ConversationAvatar } from "./avatar";
import { FILTERS, parseTagIds, type FilterId } from "./constants";
import { PlatformTabs, type PlatformId } from "./platform-tabs";
import { WaitingLabel } from "./waiting-label";

interface Props {
  conversations: Conversation[];
  /** Chats before the platform filter; the platform chips count over these. */
  scoped: Conversation[];
  /** Total before filtering; used to choose the empty-state message. */
  totalCount: number;
  search: string; onSearch: (value: string) => void;
  filter: FilterId; onFilter: (id: FilterId) => void;
  tagFilter: string; onTagFilter: (tagId: string) => void;
  platform: PlatformId; onPlatform: (id: PlatformId) => void;
  selectedKey: string | null; onSelect: (key: string) => void;
  hiddenOnMobile: boolean;
}

export function ConversationList({ conversations, scoped, totalCount, search, onSearch, filter, onFilter, tagFilter, onTagFilter, platform, onPlatform, selectedKey, onSelect, hiddenOnMobile }: Props) {
  const { viewer, staff, tags, bell } = useApp();
  const pill = (active: boolean) => cn("rounded-full border px-2.5 py-0.5 text-[13px]", active && "border-primary bg-primary-soft font-semibold text-primary");

  return (
    <div className={cn("flex min-h-0 flex-col border-r bg-card", hiddenOnMobile && "max-md:hidden")}>
      <div className="flex flex-col gap-2.5 border-b px-3.5 pb-3 pt-4">
        <h1 className="text-[21px] font-bold tracking-tight">Hộp thư</h1>
        <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Tìm tên khách hoặc nội dung…" aria-label="Tìm cuộc chat" />
        <PlatformTabs conversations={scoped} value={platform} onChange={onPlatform} />
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc">
          {FILTERS.filter((f) => !f.staffOnly || viewer.vai === "nv").map((f) =>
            <button key={f.id} aria-pressed={filter === f.id} onClick={() => onFilter(f.id)} className={pill(filter === f.id)}>{f.label}</button>)}
          <Select value={tagFilter} onChange={(e) => onTagFilter(e.target.value)} aria-label="Lọc theo thẻ" className="w-auto rounded-full px-1.5 py-0.5 text-[13px]">
            <option value="">Mọi thẻ</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </Select>
          <button aria-pressed={bell.enabled} onClick={bell.toggle} title="Kêu một tiếng khi có tin khách mới" className={pill(bell.enabled)}>🔔 Báo tin</button>
        </div>
      </div>
      <ul className="m-0 flex-1 list-none overflow-auto p-0">
        {conversations.map((c) => {
          const unread = c.unread_count > 0;
          const info = channelInfo(c.channel);
          return (
            <li key={c.key}>
              <button onClick={() => onSelect(c.key)} aria-current={c.key === selectedKey}
                className={cn("grid min-h-16 w-full grid-cols-[44px_1fr] items-center gap-3 border-b px-3.5 py-2.5 text-left transition-colors hover:bg-background", c.key === selectedKey && "bg-primary-soft hover:bg-primary-soft")}>
                <ConversationAvatar conversation={c} />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[14.5px]", unread ? "font-bold" : "font-semibold")}>{conversationName(c)}</span>
                    <span className={cn("shrink-0 text-[11px] tabular-nums", unread ? "font-semibold text-primary" : "text-muted-foreground")}>{formatShortTime(c.updated_at)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "font-semibold text-foreground" : "text-muted-foreground")}>{c.humanActive ? "✋ " : ""}{c.last_message}</span>
                    {unread && <b className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-destructive px-1.5 text-[11px] leading-none text-white" aria-label={`${c.unread_count} tin chưa đọc`}>{c.unread_count > 99 ? "99+" : c.unread_count}</b>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground empty:hidden">
                    {!platform && info && <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium"><i className="size-1.5 rounded-full" style={{ background: info.color }} aria-hidden />{info.name}{c.kind === "nhom" ? " · nhóm" : ""}</span>}
                    <WaitingLabel conversation={c} />
                    {c.assignee && viewer.vai === "chu" && <span className="whitespace-nowrap">👤 {staffName(staff, c.assignee)}</span>}
                    <TagChips ids={parseTagIds(c.tags)} tags={tags} />
                  </div>
                </div>
              </button>
            </li>
          );
        })}
        {!conversations.length && <li className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
          {totalCount ? "Không có cuộc nào khớp bộ lọc." : "Chưa có tin nhắn. Kết nối kênh ở mục Kết nối, khách nhắn là thấy ở đây."}</li>}
      </ul>
    </div>
  );
}
