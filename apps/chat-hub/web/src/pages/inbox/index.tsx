import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/app-context";
import { toast } from "@/components/ui/toast";
import { canonicalChannel } from "@/lib/channels";
import { cn } from "@/lib/utils";
import type { PlatformId } from "./platform-tabs";
import { matchesFilter, parseTagIds, type FilterId } from "./constants";
import { ConversationList } from "./conversation-list";
import { ConversationView, type RunAction } from "./conversation-view";
import { useConversation } from "./use-conversation";
import { useConversationList } from "./use-conversation-list";

export function InboxPage() {
  const { viewer, tick, selectedConversation: selectedKey, selectConversation } = useApp();
  const list = useConversationList();
  const [filter, setFilter] = useState<FilterId>("all");
  const [tagFilter, setTagFilter] = useState("");
  const [platform, setPlatform] = useState<PlatformId>("");
  const selectedRef = useRef(selectedKey);
  selectedRef.current = selectedKey;

  const { reload: reloadList } = list;
  const closeConversation = useCallback(() => selectConversation(null), [selectConversation]);
  const onUnavailable = useCallback(() => { closeConversation(); reloadList(); }, [closeConversation, reloadList]);
  const conversation = useConversation({ onLoaded: reloadList, onUnavailable });
  const { load, clear } = conversation;

  useEffect(() => { if (selectedKey) load(selectedKey); else clear(); }, [selectedKey, load, clear]);
  // Background refresh: keep the open chat's scroll position and the unsaved memory text.
  useEffect(() => { if (tick) (selectedRef.current ? load(selectedRef.current, true) : list.reload()); }, [tick, load, list.reload]);

  // `scoped` ignores the platform choice so the platform chips keep counting every platform.
  const scoped = useMemo(
    () => list.conversations.filter((c) => (!tagFilter || parseTagIds(c.tags).includes(tagFilter)) && matchesFilter(c, filter, viewer)),
    [list.conversations, tagFilter, filter, viewer]);
  const visible = useMemo(() => (platform ? scoped.filter((c) => canonicalChannel(c.channel) === platform) : scoped), [scoped, platform]);

  const run: RunAction = async (action, message, keepScroll = false) => {
    try { await action(); if (selectedKey) await load(selectedKey, keepScroll); if (message) toast(message); } catch (e) { toast((e as Error).message); }
  };

  const chat = conversation.conversation;
  return (
    <section className="grid h-screen md:grid-cols-[340px_1fr] max-md:h-[calc(100vh-62px)]">
      <ConversationList conversations={visible} scoped={scoped} totalCount={list.conversations.length} search={list.search} onSearch={list.setSearch}
        filter={filter} onFilter={setFilter} tagFilter={tagFilter} onTagFilter={setTagFilter} platform={platform} onPlatform={setPlatform}
        selectedKey={selectedKey} onSelect={selectConversation} hiddenOnMobile={!!chat} />
      <div className={cn("flex min-h-0 flex-col bg-background", !chat && "max-md:hidden")}>
        {chat ? (
          <ConversationView conversation={chat} messages={conversation.messages} messagesEl={conversation.messagesEl} memory={conversation.memory}
            run={run} onBack={() => { closeConversation(); reloadList(); }} onSent={() => load(chat.key)} />
        ) : (
          <div className="m-auto max-w-[340px] p-5 text-center text-muted-foreground">
            <p className="m-0 text-[28px]" aria-hidden>💬</p>
            <p>Chọn một cuộc chat để xem. Tin của khách trên Zalo, Fanpage, Telegram đều về đây — bot trả lời tự động, bạn vào trả lời tay bất cứ lúc nào.</p>
          </div>
        )}
      </div>
    </section>
  );
}
