import { useCallback, useState } from "react";
import type { CaptureLevel } from "@shared/ai-inspector";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Select } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { inspectorApi, type MessageTraces } from "./api";
import { fmtTime, OUTCOME_LABELS } from "./format";
import { Empty, goToPage, Remote } from "./parts";
import { TraceView } from "./trace-view";

export type InspectorTarget = { messageId: number; conversationId: string } | { traceId: string };

function NoTrace({ level, onPage }: { level: CaptureLevel; onPage: (target: string) => void }) {
  return (
    <div className="p-4">
      <Empty>
        <p className="font-semibold text-foreground">{level === "off" ? "Inspector đang tắt thu thập" : "Tin này không có trace"}</p>
        <p className="mt-1">Có thể vì:</p>
        <ul className="mx-auto mt-1 inline-block list-disc pl-5 text-left">
          <li>Tin được tạo trước khi bật Inspector.</li>
          <li>Trace đã hết hạn lưu và bị xoá.</li>
          <li>Câu này không do AI sinh (hỏi nhanh, ngoài giờ, tin nhắc, chủ trả lời).</li>
          {level === "off" && <li>Mức thu thập hiện là OFF.</li>}
        </ul>
        <div className="mt-3"><Button size="sm" onClick={() => onPage("ai-inspector:settings")}>Mở Cài đặt Inspector</Button></div>
      </Empty>
    </div>
  );
}

function MessageTraceList({ data, onPage }: { data: MessageTraces; onPage: (target: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const trace = data.items.find((t) => t.id === picked) ?? data.items[0];
  if (!trace) return <NoTrace level={data.captureLevel} onPage={onPage} />;
  return (
    <>
      {data.items.length > 1 && (
        <div className="border-b px-4 py-2">
          <Select aria-label="Chọn lượt AI của tin này" value={trace.id} onChange={(e) => setPicked(e.target.value)}>
            {data.items.map((t, i) => <option key={t.id} value={t.id}>Lượt {i + 1}/{data.items.length}: {fmtTime(t.startedAt)} · {OUTCOME_LABELS[t.outcome]} · {t.model ?? "không gọi model"}</option>)}
          </Select>
        </div>
      )}
      <TraceView key={trace.id} traceId={trace.id} onPage={onPage} />
    </>
  );
}

function ForMessage({ messageId, conversationId, onPage }: { messageId: number; conversationId: string; onPage: (target: string) => void }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.messageTraces(messageId, conversationId, signal), [messageId, conversationId]);
  return (
    <div className="flex min-h-0 flex-1 flex-col [&>[role=alert]]:m-4">
      <Remote load={load}>{(data) => <MessageTraceList data={data} onPage={onPage} />}</Remote>
    </div>
  );
}

/** Ngăn phải trên <dialog> modal: Esc đóng, trình duyệt trả focus về nút đã mở, trang phía sau giữ nguyên. */
export function InspectorDrawer({ target, onClose }: { target: InspectorTarget | null; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const onPage = (page: string) => { onClose(); goToPage(page); };
  return (
    <Dialog discardable open={target !== null} onClose={onClose} label="Kiểm tra AI"
      className={cn("m-0 ml-auto h-dvh max-h-dvh w-screen max-w-none rounded-none border-y-0 border-r-0 text-left [&>div]:flex [&>div]:h-full [&>div]:flex-col [&>div]:p-0",
        !full && "md:w-[min(94vw,920px)] md:rounded-l-2xl")}>
      <header className="flex flex-none items-center gap-2 border-b px-4 py-3">
        <h2 className="mr-auto text-base font-bold">Kiểm tra AI</h2>
        <Button size="sm" variant="ghost" className="max-md:hidden" aria-pressed={full} onClick={() => setFull(!full)}><Icon name="expand" size={14} />{full ? "Thu nhỏ" : "Toàn màn hình"}</Button>
        <Button size="icon" variant="ghost" aria-label="Đóng" onClick={onClose}><Icon name="close" size={16} /></Button>
      </header>
      {target && ("traceId" in target
        ? <TraceView key={target.traceId} traceId={target.traceId} onPage={onPage} />
        : <ForMessage key={target.messageId} {...target} onPage={onPage} />)}
    </Dialog>
  );
}
