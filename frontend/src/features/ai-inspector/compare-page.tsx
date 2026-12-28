import { useCallback, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Segmented } from "@/shared/ui/choice";
import { Select, Textarea } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { inspectorApi } from "./api";
import { delta, diffLines, diffSegments, differentConditions, fmtDelta, stableJson, textSnapshot, traceSnapshot, versionSnapshot, type Snapshot } from "./compare";
import { DIFF_MARKS, DiffView } from "./diff-view";
import { CATEGORY_LABELS, fmtMs, fmtNumber, fmtTime, fmtVnd, OUTCOME_LABELS, sourceLabel } from "./format";
import { CopyButton, Empty, Failure, Remote, Section } from "./parts";
import { defaultCall } from "./query";
import { compareStore, setCompareSide } from "./store";

type Kind = "trace" | "version" | "text";
type Side = "a" | "b";

function TracePicker({ onPick }: { onPick: (traceId: string) => void }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.traces({ page: 1, pageSize: 50 }, signal), []);
  return (
    <Remote load={load}>{({ items }) => items.length ? (
      <Select aria-label="Chọn trace" value="" onChange={(e) => onPick(e.target.value)}>
        <option value="">Chọn trace (50 lượt mới nhất)…</option>
        {items.map((t) => <option key={t.id} value={t.id}>{fmtTime(t.startedAt)} · {sourceLabel(t.source)[0]} · {OUTCOME_LABELS[t.outcome]} · {t.model ?? "không gọi model"}</option>)}
      </Select>
    ) : <Empty>Chưa có trace nào.</Empty>}</Remote>
  );
}

function VersionPicker({ onPick }: { onPick: (snapshot: Snapshot) => void }) {
  const [scope, setScope] = useState("");
  const load = useCallback(async (signal: AbortSignal) => {
    const scopes = (await inspectorApi.scopes(signal)).items;
    const current = scope || scopes[0]?.id || "";
    return { scopes, current, versions: current ? (await inspectorApi.versions(current, signal)).items : [] };
  }, [scope]);
  return (
    <Remote load={load}>{({ scopes, current, versions }) => (
      <div className="flex flex-col gap-2">
        <Select aria-label="Chọn scope" value={current} onChange={(e) => setScope(e.target.value)}>{scopes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        {versions.length ? (
          <Select aria-label="Chọn phiên bản" value="" onChange={(e) => { const v = versions.find((x) => x.id === e.target.value); if (v) onPick(versionSnapshot(v)); }}>
            <option value="">Chọn phiên bản…</option>
            {versions.map((v) => <option key={v.id} value={v.id}>v{v.version}{v.status === "draft" ? " (nháp)" : ""} · {v.changeSummary}</option>)}
          </Select>
        ) : <Empty>Scope này chưa có phiên bản.</Empty>}
      </div>
    )}</Remote>
  );
}

function SidePanel({ side, snapshot }: { side: Side; snapshot: Snapshot | null }) {
  const [kind, setKind] = useState<Kind>("trace");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pickTrace = async (traceId: string) => {
    if (!traceId) return;
    setBusy(true);
    setError("");
    try {
      const trace = await inspectorApi.trace(traceId);
      const call = defaultCall(trace.calls);
      const [segments, request] = call ? await Promise.all([inspectorApi.segments(call.id), inspectorApi.request(call.id)]) : [null, null];
      setCompareSide(side, traceSnapshot(trace, call ? { segments: segments!.items, request: request!.request, parameters: request!.parameters } : null));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const name = side.toUpperCase();
  return (
    <Card>
      <h2 className="text-sm font-semibold">Bên {name}</h2>
      {snapshot ? (
        <div className="mt-1.5">
          <p className="break-words text-[13px]">{snapshot.label}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton text={() => snapshot.text || stableJson(snapshot.request)} label={`Sao chép bên ${name}`} />
            <Button size="sm" variant="ghost" onClick={() => setCompareSide(side, null)}>Chọn nội dung khác cho bên {name}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <Segmented label={`Nguồn bên ${name}`} value={kind} onChange={setKind} options={[["trace", "Trace"], ["version", "Phiên bản"], ["text", "Dán prompt"]]} />
          <div className="mt-2">
            {kind === "trace" && <TracePicker onPick={(id) => void pickTrace(id)} />}
            {kind === "version" && <VersionPicker onPick={(next) => setCompareSide(side, next)} />}
            {kind === "text" && (
              <form onSubmit={(e) => { e.preventDefault(); setCompareSide(side, textSnapshot(`Văn bản ${name}`, text)); }}>
                <Textarea required aria-label={`Prompt bên ${name}`} value={text} onChange={(e) => setText(e.target.value)} />
                <Button className="mt-2" type="submit" size="sm">Dùng cho bên {name}</Button>
              </form>
            )}
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">Muốn so model, context, RAG hay bộ nhớ: chạy trong Playground rồi bấm “đặt làm bên {name}”.</p>
          {busy && <p role="status" className="mt-2 text-[13px] text-muted-foreground">Đang tải…</p>}
          {error && <Failure message={error} />}
        </div>
      )}
    </Card>
  );
}

function Segments({ a, b }: { a: Snapshot; b: Snapshot }) {
  const rows = diffSegments(a.segments, b.segments);
  if (!rows.length) return <Empty>Không bên nào có danh sách đoạn (chỉ trace và kết quả Playground có).</Empty>;
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => {
        const s = (r.a ?? r.b)!;
        return (
          <li key={r.key} className="rounded-lg border px-3 py-2">
            <details>
              <summary className="cursor-pointer text-[13px]">
                <Badge variant={r.type === "add" ? "ok" : r.type === "del" ? "error" : r.type === "change" ? "warn" : "default"}>{DIFF_MARKS[r.type][0]} {DIFF_MARKS[r.type][1]}</Badge>
                <b className="ml-2">{CATEGORY_LABELS[s.category]}</b>
                <span className="ml-2 break-all font-mono text-[11px] text-muted-foreground">{s.sourceType}{s.sourceReference && ` · ${s.sourceReference}`}</span>
                <span className="ml-2 text-[12px] text-muted-foreground">Token {fmtNumber(r.a?.tokenCount)} → {fmtNumber(r.b?.tokenCount)}</span>
              </summary>
              <div className="mt-2"><DiffView rows={diffLines(r.a?.content ?? "", r.b?.content ?? "")} label={`So sánh đoạn ${CATEGORY_LABELS[s.category]}`} /></div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

const METRICS: [string, keyof Pick<Snapshot, "inputTokens" | "outputTokens" | "estimatedCost" | "durationMs">, (n: number | null) => string][] = [
  ["Token vào", "inputTokens", fmtNumber], ["Token ra", "outputTokens", fmtNumber], ["Chi phí", "estimatedCost", fmtVnd], ["Thời gian", "durationMs", fmtMs],
];

function Result({ a, b }: { a: Snapshot; b: Snapshot }) {
  const [view, setView] = useState<"text" | "segments" | "json">("text");
  const conditions = differentConditions(a, b);
  return (
    <Card>
      <Alert variant="info" className="mt-0">Chỉ nêu khác biệt, không chấm chất lượng câu trả lời.</Alert>
      <Section title="Số liệu">
        <div className="overflow-x-auto">
          <Table>
            <thead><tr><Th>Chỉ số</Th><Th>A</Th><Th>B</Th><Th>Chênh (B − A)</Th></tr></thead>
            <tbody>{METRICS.map(([label, key, format]) => (
              <tr key={key}><Td>{label}</Td><Td>{format(a[key])}</Td><Td>{format(b[key])}</Td><Td>{fmtDelta(delta(a[key], b[key]), format)}</Td></tr>
            ))}</tbody>
          </Table>
        </div>
      </Section>
      <Section title="Điều kiện khác nhau">
        {conditions.length ? (
          <dl className="flex flex-col gap-1.5 text-[13px]">
            {conditions.map((c) => <div key={c.key} className="min-w-0 break-words"><dt className="font-semibold">{c.key}</dt><dd>A: {c.a}</dd><dd>B: {c.b}</dd></div>)}
          </dl>
        ) : <Empty>Không ghi nhận điều kiện nào khác nhau.</Empty>}
      </Section>
      <Section title="Khác biệt">
        <Segmented className="mb-2" label="Cách so sánh" value={view} onChange={setView} options={[["text", "Văn bản"], ["segments", "Theo đoạn"], ["json", "JSON"]]} />
        {view === "text" && <DiffView rows={diffLines(a.text, b.text)} label="So sánh văn bản" />}
        {view === "segments" && <Segments a={a} b={b} />}
        {view === "json" && <DiffView rows={diffLines(stableJson(a.request), stableJson(b.request))} label="So sánh request JSON" />}
      </Section>
      {(a.response !== null || b.response !== null) && (
        <Section title="Phản hồi"><DiffView rows={diffLines(a.response ?? "", b.response ?? "")} label="So sánh phản hồi" /></Section>
      )}
    </Card>
  );
}

export function InspectorComparePage() {
  const { a, b } = compareStore.use();
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <SidePanel side="a" snapshot={a} />
        <SidePanel side="b" snapshot={b} />
      </div>
      <div><Button disabled={!a && !b} onClick={() => compareStore.set({ a: b, b: a })}>Đổi chỗ A ↔ B</Button></div>
      {a && b ? <Result a={a} b={b} /> : <Empty>Chọn nội dung cho cả hai bên để so sánh.</Empty>}
    </div>
  );
}
