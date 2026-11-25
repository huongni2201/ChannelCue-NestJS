import { useApp } from "@/app-context";
import { api } from "@/api/endpoints";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { channelInfo, channelName } from "@/lib/channels";
import { conversationName, staffName } from "@/lib/format";
import type { Conversation } from "@/lib/types";
import { ConversationAvatar } from "./avatar";
import type { RunAction } from "./conversation-view";

export function ConversationHeader({ conversation: c, onBack, run }: { conversation: Conversation; onBack: () => void; run: RunAction }) {
  const { viewer, staff } = useApp();
  const humanActive = c.human_takeover_until > Date.now();
  const assignedToMe = c.assignee === viewer.id;

  return (
    <div className="flex flex-wrap items-center gap-3 border-b bg-card px-[18px] py-3">
      <Button size="sm" className="md:hidden" aria-label="Quay lại danh sách" onClick={onBack}>←</Button>
      <ConversationAvatar conversation={c} size="lg" />
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{conversationName(c)}</div>
        <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <i className="size-2 rounded-full" style={{ background: channelInfo(c.channel)?.color ?? "#888" }} aria-hidden />{channelName(c.channel) + (c.kind === "nhom" ? " · nhóm" : "")}
        </div>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2 text-[13px]">
        <Badge variant={humanActive ? "default" : "ok"}>{humanActive ? `✋ Bạn đang trả lời · bot nghỉ ${Math.max(1, Math.round((c.human_takeover_until - Date.now()) / 60000))} phút` : "🤖 Bot đang trả lời"}</Badge>
        {viewer.vai === "chu" && staff.length > 0 && (
          <Select className="w-auto px-1.5 py-1" aria-label="Giao cuộc cho" value={c.assignee || ""}
            onChange={(e) => run(() => api.inbox.assign(c.key, e.target.value || null), e.target.value ? "Đã giao cho " + staffName(staff, e.target.value) : "Đã bỏ giao")}>
            <option value="">Chưa giao</option>
            {staff.map((member) => <option key={member.id} value={member.id}>👤 {member.name}</option>)}
            {c.assignee && !staff.some((member) => member.id === c.assignee) && <option value={c.assignee}>nhân viên đã xoá</option>}
          </Select>
        )}
        {viewer.vai === "nv" && <Button size="sm" onClick={() => run(() => api.inbox.assign(c.key, assignedToMe ? null : viewer.id ?? null), assignedToMe ? "Đã trả về Chưa giao" : "Cuộc này là của bạn")}>{assignedToMe ? "Trả về chưa giao" : "Nhận cuộc này"}</Button>}
        <Button size="sm" onClick={() => run(() => api.inbox.setHumanTakeover(c.key, !humanActive), "")}>{humanActive ? "Trả lại cho bot" : "Tôi trả lời"}</Button>
        <Button size="sm" onClick={() => run(() => api.inbox.setResolved(c.key, !c.resolved), c.resolved ? "Đã mở lại" : "Đã xong — khách nhắn lại sẽ tự mở")}>{c.resolved ? "↺ Mở lại" : "✓ Xong"}</Button>
      </div>
    </div>
  );
}
