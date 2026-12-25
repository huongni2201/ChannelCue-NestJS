import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../context";
import { toast } from "@/shared/ui/toast";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import { matchesFilter, parseTagIds, type FilterId } from "./constants";
import { ConversationList } from "./conversation-list";
import { ConversationView, type RunAction } from "./conversation-view";
import { useConversation } from "./use-conversation";
import { useConversationList } from "./use-conversation-list";

/** `className` overrides the default box (sized for the Dashboard's padded page area). */
export function InboxPage({ className }: { className?: string } = {}) {
  const { tick, selectedConversation: selectedKey, selectConversation } = useApp();
  const [filter, setFilter] = useState<FilterId>("all");
  const [tagFilter, setTagFilter] = useState("");
  const list = useConversationList(filter, tagFilter);
  const selectedRef = useRef(selectedKey);
  selectedRef.current = selectedKey;

  const { reload: reloadList } = list;
  useEffect(() => { if (list.error) toast(list.error); }, [list.error]);
  const closeConversation = useCallback(() => selectConversation(null), [selectConversation]);
  const onUnavailable = useCallback(() => { closeConversation(); reloadList(); }, [closeConversation, reloadList]);
  const conversation = useConversation({ onLoaded: reloadList, onUnavailable });
  const { load, clear } = conversation;

  useEffect(() => { if (selectedKey) load(selectedKey); else clear(); }, [selectedKey, load, clear]);
  // Background refresh: keep the open chat's scroll position and the unsaved memory text.
  useEffect(() => { if (tick) (selectedRef.current ? load(selectedRef.current, true) : list.reload()); }, [tick, load, list.reload]);

  const visible = useMemo(
    () => list.conversations.filter((c) => (!tagFilter || parseTagIds(c.tags).includes(tagFilter)) && matchesFilter(c, filter)),
    [list.conversations, tagFilter, filter]);

  const run: RunAction = async (action, message, keepScroll = false) => {
    try { await action(); if (selectedKey && selectedKey === selectedRef.current) await load(selectedKey, keepScroll); if (message) toast(message); } catch (e) { toast((e as Error).message); }
  };

  const chat = conversation.conversation;
  return (
    <section className={cn("grid h-[calc(100vh-12rem)] min-h-[480px] overflow-hidden rounded-xl border md:grid-cols-[340px_1fr]", className)}>
      <ConversationList conversations={visible} narrowed={filter !== "all" || !!tagFilter || !!list.search.trim()} search={list.search} onSearch={list.setSearch}
        filter={filter} onFilter={setFilter} tagFilter={tagFilter} onTagFilter={setTagFilter}
        selectedKey={selectedKey} onSelect={selectConversation} hiddenOnMobile={!!chat} onMore={list.more} loading={list.loading} error={list.error} />
      <div className={cn("flex min-h-0 flex-col bg-background", !chat && "max-md:hidden")}>
        {chat ? (
          <ConversationView conversation={chat} messages={conversation.messages} messagesEl={conversation.messagesEl} memory={conversation.memory}
            run={run} onBack={() => { closeConversation(); reloadList(); }} onSent={async () => { if (selectedRef.current === chat.key) await load(chat.key); }} />
        ) : (
          <div className="m-auto max-w-[340px] p-6 text-center text-muted-foreground">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <Icon name="message" size={24} />
            </div>
            <p className="text-[13px] leading-relaxed">Chọn một cuộc chat để xem. Tin của khách trên Zalo, Fanpage, Telegram đều về đây — bot trả lời tự động, bạn vào trả lời tay bất cứ lúc nào.</p>
          </div>
        )}
      </div>
    </section>
  );
}
