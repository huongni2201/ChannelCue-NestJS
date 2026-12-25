import { useCallback, useState } from "react";
import type { InspectorTab, ModelCallSummary, TraceDetail } from "@shared/ai-inspector";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Select } from "@/shared/ui/input";
import { inspectorApi } from "./api";
import { DiagnosticList } from "./diagnostic-list";
import { OUTCOME_LABELS } from "./format";
import { Empty, Remote } from "./parts";
import { defaultCall } from "./query";
import { seedPlayground } from "./store";
import { Suggestions } from "./suggestions";
import { PANEL_ID, TabBar, tabId } from "./tab-bar";
import { ExternalTab, MemoryTab } from "./tab-data";
import { MessagesTab, PromptTab, RequestTab } from "./tab-input";
import { KnowledgeTab } from "./tab-knowledge";
import { ResponseTab, TokensTab } from "./tab-output";
import { OverviewTab } from "./tab-overview";
import { ToolsTab } from "./tab-tools";

const CALL_TABS: ReadonlySet<InspectorTab> = new Set<InspectorTab>(["prompt", "messages", "request", "response", "tokens"]);

function Banners({ trace, onPage }: { trace: TraceDetail; onPage: (target: string) => void }) {
  return (
    <>
      {trace.captureLevel === "metadata" && (
        <Alert variant="info" className="mt-0 flex flex-wrap items-center justify-between gap-2">
          <span>Chỉ lưu số liệu, <b>không lưu nội dung</b>. Bật REDACTED trong Cài đặt để xem prompt của các lượt sau.</span>
          <Button size="sm" onClick={() => onPage("ai-inspector:settings")}>Mở Cài đặt</Button>
        </Alert>
      )}
      {trace.redacted && <Alert variant="info" className="mt-0">Đã che thông tin nhạy cảm (khoá, số điện thoại, email…) trước khi lưu.</Alert>}
      {trace.truncated && <Alert className="mt-0">Nội dung quá dài nên đã bị cắt khi lưu trace. Phần model nhận được có thể dài hơn phần hiện ở đây.</Alert>}
      {trace.expiresAt < Date.now() && <Alert className="mt-0">Trace đã quá hạn lưu và sẽ bị xoá ở lần dọn tới.</Alert>}
      {trace.status === "running" && <Alert variant="info" className="mt-0">Lượt này đang chạy, số liệu chưa đầy đủ.</Alert>}
    </>
  );
}

function Panels({ trace, onPage }: { trace: TraceDetail; onPage: (target: string) => void }) {
  const [tab, setTab] = useState<InspectorTab>("overview");
  const [callId, setCallId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const call: ModelCallSummary | undefined = trace.calls.find((c) => c.id === callId) ?? defaultCall(trace.calls);
  const open = (next: InspectorTab, forCall: string | null = null, segment: string | null = null) => {
    setTab(next);
    setFocusId(segment);
    if (forCall) setCallId(forCall);
  };
  const callTab = () => {
    if (!call) return <Empty>Lượt này không gọi model (kết cục: {OUTCOME_LABELS[trace.outcome]}).</Empty>;
    if (tab === "prompt") return <PromptTab key={call.id} call={call} focusId={focusId} />;
    if (tab === "messages") return <MessagesTab key={call.id} call={call} />;
    if (tab === "request") return <RequestTab key={call.id} call={call} />;
    if (tab === "response") return <ResponseTab key={call.id} call={call} />;
    return <TokensTab key={call.id} call={call} trace={trace} />;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <TabBar tab={tab} onChange={(next) => open(next)} counts={{ diagnostics: trace.diagnostics.length, tools: trace.tools.length }} />
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={tabId(tab)} tabIndex={0} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
        <Banners trace={trace} onPage={onPage} />
        {tab === "overview" && <Button size="sm" className="mb-3" onClick={() => { seedPlayground({ traceId: trace.id }); onPage("ai-inspector:playground"); }}>Thử trong Playground</Button>}
        {CALL_TABS.has(tab) && trace.calls.length > 1 && call && (
          <Select aria-label="Chọn lần gọi model" className="mb-3" value={call.id} onChange={(e) => { setCallId(e.target.value); setFocusId(null); }}>
            {trace.calls.map((c) => <option key={c.id} value={c.id}>Lần gọi {c.sequence}: {c.purpose} · {c.model}{c.status === "error" ? " · lỗi" : ""}</option>)}
          </Select>
        )}
        {CALL_TABS.has(tab) && callTab()}
        {tab === "overview" && <OverviewTab trace={trace} />}
        {tab === "diagnostics" && <>
          <DiagnosticList items={trace.diagnostics} onPage={onPage}
            onTab={(next, forCall) => open(next, forCall)} onSegment={(segment, forCall) => open("prompt", forCall, segment)} />
          <Suggestions traceId={trace.id} calls={trace.calls} onSegment={(segment, forCall) => open("prompt", forCall, segment)} />
        </>}
        {tab === "knowledge" && <KnowledgeTab records={trace.retrieval} />}
        {tab === "external" && <ExternalTab records={trace.external} />}
        {tab === "memory" && <MemoryTab memory={trace.memory} />}
        {tab === "tools" && <ToolsTab tools={trace.tools} />}
      </div>
    </div>
  );
}

export function TraceView({ traceId, onPage }: { traceId: string; onPage: (target: string) => void }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.trace(traceId, signal), [traceId]);
  return (
    <div className="flex min-h-0 flex-1 flex-col [&>[role=alert]]:m-4">
      <Remote load={load}>{(trace) => <Panels trace={trace} onPage={onPage} />}</Remote>
    </div>
  );
}
