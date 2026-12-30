import { useCallback, useRef, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { toast } from "@/shared/ui/toast";
import { STEP_LABELS, type ReviewView, type Step } from "@shared/content-review";
import { contentLabel, contentOf } from "@shared/post-content";
import { readSession, sendAction, type Act } from "./api";
import { Connections } from "./connections";
import { Crew, Preview } from "./preview";
import { Thread } from "./thread";
import { Usage } from "./verdict";

/** Chỉ làm mới nhanh khi có lượt đang chạy. */
const RUNNING_POLL_MS = 2000;
const poll = (data?: ReviewView) => (data?.running ? RUNNING_POLL_MS : undefined);
const STATE: Record<"open" | "locked" | "stale", string> = { open: "Đang xét", locked: "Đã chốt", stale: "Cần chốt lại" };

export function SessionView({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const load = useCallback((signal: AbortSignal) => readSession(sessionId, signal), [sessionId]);
  const remote = useRemote(load, poll);
  const [quote, setQuote] = useState("");
  const [shownId, setShownId] = useState<string | null>(null);
  const paper = useRef<HTMLDivElement>(null);
  /** Mở một bản ở khung bài; màn hẹp thì khung bài nằm dưới chat nên phải cuộn tới. */
  const show = (versionId: string | null, mark = "") => {
    setQuote(mark);
    setShownId(versionId);
    paper.current?.scrollIntoView({ block: "nearest" });
  };
  const view = remote.data;

  const act: Act = async (action) => {
    if (!view) return false;
    try {
      remote.replace(await sendAction(sessionId, view.session.revision, action));
      return true;
    } catch (e) {
      toast((e as Error).message);
      await remote.reload();
      return false;
    }
  };

  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>← Danh sách</Button>
        {view && view.session.status !== "cancelled" && (
          <div className="flex gap-1.5" role="group" aria-label="Cách chỉnh sửa">
            {([["ask", "Hỏi trước khi sửa"], ["auto", "Tự động sửa"]] as const).map(([mode, label]) => (
              <Button key={mode} size="sm" variant={view.session.mode === mode ? "default" : "ghost"} aria-pressed={view.session.mode === mode} onClick={() => act({ type: "mode", mode })}>{label}</Button>
            ))}
          </div>
        )}
      </div>
      {remote.error && <Alert variant="error">{remote.error} <Button size="sm" onClick={remote.reload}>Thử lại</Button></Alert>}
      {!view && !remote.error && <p className="m-0 text-sm text-muted-foreground">Đang tải phiên…</p>}
      {view && (
        <>
          <h2 className="m-0 break-words text-base font-semibold">{view.session.snapshot.title}</h2>
          <p className="m-0 text-xs text-muted-foreground">{contentLabel(contentOf(view.session.snapshot))}</p>
          <Journey view={view} />
          {view.ideaChanged && <Alert>Ý tưởng gốc đã đổi. Phiên này giữ bản chép lúc mở.</Alert>}
          {view.session.notice && <Alert>{view.session.notice}</Alert>}
          <div className="grid items-start gap-3.5 lg:grid-cols-[1.35fr_1fr]">
            <Thread view={view} act={act} onQuote={(text, versionId) => show(versionId, text)} onShow={show} />
            <div className="grid min-w-0 gap-3.5">
              <div ref={paper} className="min-w-0"><Preview view={view} act={act} quote={quote} shownId={shownId} onShow={setShownId} /></div>
              <Crew view={view} act={act} />
              <Usage view={view} act={act} />
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">Kết nối AI</summary>
                <div className="mt-2"><Connections /></div>
              </details>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Journey({ view }: { view: ReviewView }) {
  const { session } = view;
  const steps = (["plan", "content"] as Step[]).map((step) => ({
    label: STEP_LABELS[step], active: session.status === "open" && session.step === step,
    state: session.step === step || session.steps[step].status !== "open" ? STATE[session.steps[step].status] : "Chưa tới",
  }));
  steps.push({ label: "Bài chờ duyệt", active: session.status === "done", state: session.postId ? "Đã tạo" : "Chưa tạo" });
  return (
    <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.active ? "step" : undefined} className="min-w-0">
          <Card className={s.active ? "border-primary p-2.5 md:p-3" : "p-2.5 md:p-3"}>
            <p className="m-0 break-words text-[13px] font-semibold">{i + 1} · {s.label}</p>
            <Badge variant={s.active ? "ok" : "default"}>{s.state}</Badge>
          </Card>
        </li>
      ))}
    </ol>
  );
}
