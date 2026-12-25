import { useCallback, useState } from "react";
import type { PlaygroundDraft, RunMode } from "@shared/ai-inspector";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { inspectorApi } from "./api";
import { resultSnapshot } from "./compare";
import { DraftForm } from "./draft-form";
import { ConfirmDialog, Empty, Failure, goToPage, Loading, Remote } from "./parts";
import { runDraft } from "./playground-draft";
import { PreviewResult } from "./preview-result";
import { playgroundStore, seedPlayground, setCompareSide, type PlaygroundState, type Seed } from "./store";

const MODE_LABELS: Record<RunMode, string> = { preview: "Preview", mock: "Mock Run", live: "Live AI Test" };

function Source({ seed }: { seed: Seed }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const source = await inspectorApi.playgroundDraft(seed, signal);
    const draft: PlaygroundDraft = { ...source.draft, ...seed.override };
    if (!signal.aborted) playgroundStore.set((s) => s.seed === seed ? { ...s, original: draft, draft, notes: source.notes } : s);
    return source;
  }, [seed]);
  return <Remote load={load}>{() => <Loading />}</Remote>;
}

function Editor({ state, draft }: { state: PlaygroundState; draft: PlaygroundDraft }) {
  const [busy, setBusy] = useState<RunMode | null>(null);
  const [error, setError] = useState("");
  const [confirmLive, setConfirmLive] = useState(false);
  const loadSettings = useCallback((signal: AbortSignal) => inspectorApi.settings(signal), []);
  const settings = useRemote(loadSettings);
  const loadFacets = useCallback((signal: AbortSignal) => inspectorApi.facets(signal), []);
  const facets = useRemote(loadFacets);
  const liveEnabled = settings.data?.settings.liveTestEnabled === true;
  const sent = runDraft(draft, state.off);
  const patch = (next: Partial<PlaygroundState>) => playgroundStore.set((s) => ({ ...s, ...next }));
  const form = () => document.getElementById("playground-form") as HTMLFormElement;

  const run = async (mode: RunMode) => {
    if (busy || !form().reportValidity()) return;
    const { seed, mockResponse } = state;
    setBusy(mode);
    setError("");
    try {
      const value = await inspectorApi.playgroundRun({
        draft: sent, mode, ...(mode === "mock" && mockResponse.trim() && { mockResponse }), ...(mode === "live" && { confirmLive: true }),
      });
      // Bỏ kết quả nếu trong lúc chạy đã chuyển sang bản sao khác.
      playgroundStore.set((s) => s.seed === seed ? { ...s, result: { value, draft: sent } } : s);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };
  const compare = (side: "a" | "b") => {
    if (!state.result) return;
    setCompareSide(side, resultSnapshot(`Playground ${MODE_LABELS[state.result.value.mode]} · ${state.result.draft.model}`, state.result.value, state.result.draft));
    toast(`Đã đưa vào bên ${side.toUpperCase()} của So sánh`);
  };
  const stale = state.result && JSON.stringify(state.result.draft) !== JSON.stringify(sent);

  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <Card>
        {state.notes.length > 0 && <Alert className="mt-0"><ul className="list-disc pl-4">{state.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></Alert>}
        <form id="playground-form" key={state.revision} onSubmit={(e) => { e.preventDefault(); void run("preview"); }}>
          <DraftForm draft={draft} onChange={(next) => patch({ draft: next })} off={state.off} onOff={(off) => patch({ off })} models={facets.data?.models} />
          <Field label="Phản hồi giả cho Mock Run (để trống = câu mặc định có nhãn MOCK)"><Textarea className="min-h-[60px]" value={state.mockResponse} onChange={(e) => patch({ mockResponse: e.target.value })} /></Field>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" variant="default" disabled={!!busy}>{busy === "preview" ? "Đang dựng…" : "Preview"}</Button>
            <Button disabled={!!busy} onClick={() => void run("mock")}>{busy === "mock" ? "Đang chạy…" : "Mock Run"}</Button>
            <Button disabled={!!busy || !liveEnabled} aria-describedby="live-note" onClick={() => { if (form().reportValidity()) setConfirmLive(true); }}>{busy === "live" ? "Đang gọi AI…" : "Live AI Test"}</Button>
            <Button variant="ghost" onClick={() => patch({ draft: structuredClone(state.original), off: [], mockResponse: "", result: null, revision: state.revision + 1 })}>Đặt lại</Button>
          </div>
          <p id="live-note" className="mt-1.5 text-[12px] text-muted-foreground">
            {liveEnabled ? "Live AI Test gọi nhà cung cấp thật và có thể tốn phí; chỉ chạy khi bạn xác nhận." : "Live AI Test đang tắt."}
            {!liveEnabled && settings.data && <> <button type="button" className="cursor-pointer underline" onClick={() => goToPage("ai-inspector:settings")}>Bật trong Cài đặt</button></>}
          </p>
          {settings.error && <Failure message={settings.error} onRetry={() => void settings.reload()} />}
        </form>
      </Card>

      <Card>
        {error && <Failure message={error} />}
        {!state.result && !error && <Empty>Chưa chạy. Preview dựng request mà không gọi AI.</Empty>}
        {state.result && (
          <>
            {stale && <Alert className="mt-0">Bản nháp đã đổi sau lần chạy này; kết quả dưới đây là của bản cũ.</Alert>}
            <div className="mb-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => compare("a")}>So sánh: đặt làm bên A</Button>
              <Button size="sm" onClick={() => compare("b")}>So sánh: đặt làm bên B</Button>
              <Button size="sm" variant="ghost" onClick={() => goToPage("ai-inspector:compare")}>Mở So sánh</Button>
            </div>
            <PreviewResult result={state.result.value} />
          </>
        )}
      </Card>

      <ConfirmDialog open={confirmLive} title="Chạy bằng AI thật?" confirmLabel="Chạy, chấp nhận có thể tốn phí" onClose={() => setConfirmLive(false)} onConfirm={() => void run("live")}>
        Lượt chạy này <b>có thể tốn phí</b> và gửi nội dung thử tới nhà cung cấp (model {draft.model}). Không gửi tin cho khách, không tạo đơn, không sửa dữ liệu.
      </ConfirmDialog>
    </div>
  );
}

export function InspectorPlaygroundPage() {
  const state = playgroundStore.use();
  const loadScopes = useCallback((signal: AbortSignal) => inspectorApi.scopes(signal), []);
  const scopes = useRemote(loadScopes);
  const [nextScope, setNextScope] = useState<string | null>(null);
  const scope = state.draft?.scope ?? state.seed.scope ?? "";
  const dirty = JSON.stringify(state.draft) !== JSON.stringify(state.original);

  return (
    <div className="flex flex-col gap-3">
      <Alert variant="info" className="my-0">Bản sao độc lập: <b>không gửi tin, không tạo đơn, không sửa dữ liệu</b> hay cấu hình bot. Chỉ dùng dữ liệu giả.</Alert>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Scope prompt" className="mt-0 min-w-[200px]">
          <Select value={scope} onChange={(e) => { if (dirty) setNextScope(e.target.value); else seedPlayground({ scope: e.target.value }); }}>
            {!scopes.data?.items.some((s) => s.id === scope) && <option value={scope}>{scope || "Chưa chọn"}</option>}
            {scopes.data?.items.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        {state.seed.traceId && <p className="pb-2 text-[12.5px] text-muted-foreground">Sao chép từ trace <code className="break-all">{state.seed.traceId}</code></p>}
      </div>
      {scopes.error && <Failure message={scopes.error} onRetry={() => void scopes.reload()} />}
      {state.draft ? <Editor state={state} draft={state.draft} /> : <Source seed={state.seed} />}
      <ConfirmDialog open={nextScope !== null} title="Bỏ bản nháp đang sửa?" confirmLabel="Đổi scope" onClose={() => setNextScope(null)} onConfirm={() => seedPlayground({ scope: nextScope ?? "" })}>
        Đổi scope sẽ nạp bản sao mới; những gì bạn đã sửa trong Playground bị bỏ.
      </ConfirmDialog>
    </div>
  );
}
