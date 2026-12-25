// Tab đầu vào của một lần gọi: Prompt, Messages, Request. Mỗi tab tự tải phần mình khi mở.
import { useCallback, useState } from "react";
import type { ModelCallSummary } from "@shared/ai-inspector";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { buttonVariants } from "@/shared/ui/button";
import { Chip } from "@/shared/ui/choice";
import { inspectorApi } from "./api";
import { BOUNDARY_NOTES, TEXT_BOUNDARIES } from "./format";
import { JsonView } from "./json-view";
import { Code, CopyButton, Empty, Remote, Section } from "./parts";
import { providerBlocks, requestText } from "./request";
import { SegmentList } from "./segment-list";

const NO_CONTENT = "Lượt này chỉ lưu số liệu, không lưu nội dung request.";
const useRequest = (callId: string) => useCallback((signal: AbortSignal) => inspectorApi.request(callId, signal), [callId]);

export function PromptTab({ call, focusId }: { call: ModelCallSummary; focusId: string | null }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.segments(call.id, signal), [call.id]);
  const [view, setView] = useState<"segments" | "text">("segments");
  return (
    <>
      {TEXT_BOUNDARIES.has(call.captureBoundary) && (
        <div role="group" aria-label="Kiểu xem prompt" className="mb-3 flex flex-wrap gap-1.5">
          <Chip active={view === "segments"} onClick={() => setView("segments")}>Theo đoạn</Chip>
          <Chip active={view === "text"} onClick={() => setView("text")}>Văn bản ghép</Chip>
        </div>
      )}
      {view === "segments"
        ? <Remote load={load}>{({ items }) => <SegmentList segments={items} focusId={focusId} />}</Remote>
        : <JoinedText callId={call.id} />}
    </>
  );
}

function JoinedText({ callId }: { callId: string }) {
  return (
    <Remote load={useRequest(callId)}>{({ request }) => {
      const text = requestText(request);
      if (text === null) return <Empty>{request == null ? NO_CONTENT : "Request này không phải một chuỗi prompt. Xem tab Request."}</Empty>;
      return <><div className="mb-2"><CopyButton text={() => text} /></div><Code className="max-h-[60vh]">{text}</Code></>;
    }}</Remote>
  );
}

export function MessagesTab({ call }: { call: ModelCallSummary }) {
  return (
    <Remote load={useRequest(call.id)}>{({ request }) => {
      const blocks = providerBlocks(request);
      if (!blocks.length) return <Empty>{NO_CONTENT}</Empty>;
      return (
        <>
          <p className="mb-2 text-[12.5px] text-muted-foreground">Theo đúng thứ tự và tên trường trong payload gửi {call.provider}.{typeof request === "string" && " Đường gọi này gửi một chuỗi, không có danh sách message hay role."}</p>
          <ol className="flex flex-col gap-2">
            {blocks.map((b) => (
              <li key={b.field} className="rounded-lg border px-3 py-2">
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  {b.role && <Badge variant="info">{b.role}</Badge>}
                  <span className="break-all font-mono text-[11.5px] text-muted-foreground">{b.field}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {b.parts.map((part, i) => part.kind === "media"
                    ? <p key={i} className="break-all rounded-lg border border-dashed px-3 py-2 text-[12.5px]"><b>Tệp đa phương tiện:</b> {part.text}</p>
                    : <Code key={i} className="max-h-60">{part.text}</Code>)}
                  {!b.parts.length && <p className="text-[12.5px] text-muted-foreground">(không có nội dung)</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      );
    }}</Remote>
  );
}

export function RequestTab({ call }: { call: ModelCallSummary }) {
  return (
    <>
      <Alert variant="info" className="mt-0"><b>Điểm ghi nhận: {call.captureBoundary}.</b> {BOUNDARY_NOTES[call.captureBoundary]}</Alert>
      <div className="mb-3">
        <a className={buttonVariants({ size: "sm" })} href={inspectorApi.exportUrl(call.traceId)} download>Tải trace (JSON đã làm sạch)</a>
      </div>
      <Remote load={useRequest(call.id)}>{({ request, parameters }) => (
        <>
          <Section title="Tham số">{Object.keys(parameters).length ? <JsonView value={parameters} label="Tham số" /> : <Empty>Không ghi tham số.</Empty>}</Section>
          <Section title="Request">{request == null ? <Empty>{NO_CONTENT}</Empty> : <JsonView value={request} label="Request" />}</Section>
        </>
      )}</Remote>
    </>
  );
}
