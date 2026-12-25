import { useCallback, useState } from "react";
import type { PromptScope, PromptVersion, RunMode, TestCase, TestRun, TestStatus } from "@shared/ai-inspector";
import { useRemote } from "@/shared/lib/use-remote";
import { ConfirmButton } from "@/shared/ui/action-button";
import { Alert } from "@/shared/ui/alert";
import { Badge, type BadgeProps } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { inspectorApi } from "./api";
import { fmtMs, fmtTime } from "./format";
import { Code, ConfirmDialog, Empty, Failure, Remote, Section } from "./parts";
import { compareRuns, newCase } from "./playground-draft";
import { ASSERTION_LABELS, TestEditor } from "./test-editor";

const STATUS: Record<TestStatus, [mark: string, variant: BadgeProps["variant"]]> = { PASS: ["✓", "ok"], FAIL: ["✕", "error"], SKIPPED: ["–", "default"], BLOCKED: ["!", "warn"] };
const MODES: Record<RunMode, string> = { mock: "Mock (dữ liệu giả lập)", preview: "Preview (chỉ kiểm prompt)", live: "Live AI (có thể tốn phí)" };
const LIVE_VERSION = "live";
const NO_COMPARE = "";

const Status = ({ status }: { status: TestStatus | null }) =>
  status === null ? <span className="text-muted-foreground">Không chạy</span> : <Badge variant={STATUS[status][1]}><span aria-hidden="true">{STATUS[status][0]}</span>{status}</Badge>;

const runTitle = (run: TestRun) => `${run.versionLabel} · ${run.mode} · ${fmtTime(run.at)}`;
const summary = (run: TestRun) => (Object.keys(STATUS) as TestStatus[]).map((s) => `${s} ${run.summary[s] ?? 0}`).join(" · ");

function RunResult({ run }: { run: TestRun }) {
  return (
    <Section title={`Kết quả: ${runTitle(run)}`}>
      <p className="mb-2 text-[13px] font-semibold">{summary(run)}</p>
      {run.mode === "mock" && <Alert variant="info">Dữ liệu giả lập: kết quả mock không đánh giá chất lượng model.</Alert>}
      <ul className="flex flex-col gap-2">
        {run.results.map((r) => (
          <li key={r.caseId} className="rounded-lg border px-3 py-2">
            <details open={r.status !== "PASS"}>
              <summary className="cursor-pointer text-[13px]"><Status status={r.status} /> <b className="ml-1 break-words">{r.caseName}</b> <span className="text-muted-foreground">· {fmtMs(r.durationMs)}</span></summary>
              <ul className="mt-2 flex flex-col gap-2">
                {r.checks.map((c, i) => (
                  <li key={i} className="border-t pt-2 text-[12.5px]">
                    <Status status={c.status} /> <b>{ASSERTION_LABELS[c.assertion.type]}</b> ({c.assertion.target}) <span className="break-all">{c.assertion.value}</span>
                    <p className="mt-1 break-words"><b>Mong đợi:</b> {c.expected}</p>
                    <p className="break-words"><b>Thực tế:</b> {c.actual}</p>
                    <p className="break-words text-muted-foreground"><b>Bằng chứng:</b> {c.evidence}</p>
                  </li>
                ))}
              </ul>
              {!r.checks.length && <Code className="mt-2">Không có điều kiện nào được kiểm.</Code>}
            </details>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Comparison({ a, b }: { a: TestRun; b: TestRun }) {
  const rows = compareRuns(a, b);
  return (
    <Section title={`So sánh: ${a.versionLabel} (A) và ${b.versionLabel} (B)`}>
      <p className="mb-2 text-[13px]">{rows.filter((r) => r.changed).length}/{rows.length} test case đổi kết quả.</p>
      <div className="overflow-x-auto">
        <Table>
          <thead><tr><Th>Test case</Th><Th>A</Th><Th>B</Th><Th>Đổi?</Th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.caseId}><Td className="break-words">{r.caseName}</Td><Td><Status status={r.a} /></Td><Td><Status status={r.b} /></Td><Td>{r.changed ? "Đổi" : "Giống"}</Td></tr>)}</tbody>
        </Table>
      </div>
    </Section>
  );
}

interface Data { cases: TestCase[]; runs: TestRun[]; scopes: PromptScope[]; scope: string; versions: PromptVersion[] }

function Suite({ data, reload, onScope }: { data: Data; reload: () => Promise<void>; onScope: (scope: string) => void }) {
  const [editing, setEditing] = useState<TestCase | Omit<TestCase, "id"> | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [version, setVersion] = useState(LIVE_VERSION);
  const [against, setAgainst] = useState(NO_COMPARE);
  const [mode, setMode] = useState<RunMode>("mock");
  const [results, setResults] = useState<TestRun[]>([]);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loadSettings = useCallback((signal: AbortSignal) => inspectorApi.settings(signal), []);
  const liveEnabled = useRemote(loadSettings).data?.settings.liveTestEnabled === true;
  const cases = data.cases.filter((c) => c.input.scope === data.scope);
  const selected = picked.filter((id) => cases.some((c) => c.id === id));

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const execute = (caseIds: string[]) => attempt(async () => {
    const run = (versionId: string) => inspectorApi.runTests({
      scope: data.scope, caseIds, mode, ...(versionId !== LIVE_VERSION && { versionId }), ...(mode === "live" && { confirmLive: true }),
    });
    setResults([]);
    const first = await run(version);
    setResults(against === NO_COMPARE ? [first] : [first, await run(against)]);
    await reload();
  });
  const start = (caseIds: string[]) => { if (mode === "live") setConfirm(caseIds); else void execute(caseIds); };
  // Persona để trống trong test case = dùng nội dung đang chạy (hoặc phiên bản được chọn khi chạy).
  const create = () => attempt(async () => setEditing(newCase({ ...(await inspectorApi.playgroundDraft({ scope: data.scope })).draft, persona: "" })));

  if (editing) return <TestEditor initial={editing} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); void reload(); }} />;

  const versionOptions = [<option key={LIVE_VERSION} value={LIVE_VERSION}>Theo test case (persona trống = đang chạy)</option>,
    ...data.versions.map((v) => <option key={v.id} value={v.id}>v{v.version}{v.status === "draft" ? " (nháp)" : ""} · {v.changeSummary}</option>)];

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <div className="grid gap-x-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Scope prompt" className="mt-0"><Select value={data.scope} onChange={(e) => onScope(e.target.value)}>{data.scopes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
          <Field label="Phiên bản chạy" className="mt-0"><Select value={version} onChange={(e) => setVersion(e.target.value)}>{versionOptions}</Select></Field>
          <Field label="So với phiên bản" className="mt-0"><Select value={against} onChange={(e) => setAgainst(e.target.value)}><option value={NO_COMPARE}>Không so sánh</option>{versionOptions}</Select></Field>
          <Field label="Chế độ" className="mt-0"><Select value={mode} onChange={(e) => setMode(e.target.value as RunMode)}>{(Object.keys(MODES) as RunMode[]).map((m) => <option key={m} value={m} disabled={m === "live" && !liveEnabled}>{MODES[m]}</option>)}</Select></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="default" disabled={busy || !selected.length} onClick={() => start(selected)}>Chạy đã chọn ({selected.length})</Button>
          <Button disabled={busy || !cases.length} onClick={() => start(cases.map((c) => c.id))}>Chạy tất cả ({cases.length})</Button>
          <Button disabled={busy} onClick={() => void create()}>Tạo test case</Button>
          <Button disabled={busy} onClick={() => void attempt(async () => { const { added } = await inspectorApi.seedTests(); toast(`Đã nạp ${added} mẫu`); await reload(); })}>Nạp bộ mẫu (dữ liệu giả)</Button>
        </div>
        <p className="mt-1.5 text-[12px] text-muted-foreground">Chạy test không gửi tin, không tạo đơn. Kết quả mock không phải đánh giá chất lượng model.</p>
        {busy && <p role="status" className="mt-2 text-[13px] text-muted-foreground">Đang xử lý…</p>}
        {error && <Failure message={error} />}
      </Card>

      {!cases.length && <Empty>Scope này chưa có test case. Bấm “Tạo test case” hoặc “Nạp bộ mẫu”.</Empty>}
      <ul className="flex flex-col gap-2" aria-label="Test case">
        {cases.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2">
            <Checkbox className="min-w-0 flex-1 basis-[200px]" checked={selected.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id))}>
              <span className="min-w-0"><b className="break-words">{c.name}</b><span className="block break-words text-[12px] text-muted-foreground">{c.assertions.length} điều kiện{c.tags.length > 0 && ` · ${c.tags.join(", ")}`}</span></span>
            </Checkbox>
            <Button size="sm" disabled={busy} aria-label={`Chạy ${c.name}`} onClick={() => start([c.id])}>Chạy</Button>
            <Button size="sm" aria-label={`Sửa ${c.name}`} onClick={() => setEditing(c)}>Sửa</Button>
            <ConfirmButton size="sm" variant="destructive" disabled={busy} onConfirm={async () => { await inspectorApi.deleteTest(c.id); await reload(); }} />
          </li>
        ))}
      </ul>

      {results.length > 0 && (
        <Card>
          {results.length === 2 && <Comparison a={results[0]} b={results[1]} />}
          {results.map((run) => <RunResult key={run.id} run={run} />)}
        </Card>
      )}

      {data.runs.some((r) => r.scope === data.scope) && (
        <Card>
          <Section title="Lịch sử chạy">
            <ul className="flex flex-col gap-1.5">
              {data.runs.filter((r) => r.scope === data.scope).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 break-words">{runTitle(r)} · {summary(r)}</span>
                  <Button size="sm" aria-label={`Xem lần chạy ${runTitle(r)}`} onClick={() => setResults([r])}>Xem</Button>
                </li>
              ))}
            </ul>
          </Section>
        </Card>
      )}

      <ConfirmDialog open={confirm !== null} title="Chạy test bằng AI thật?" confirmLabel="Chạy, chấp nhận có thể tốn phí" onClose={() => setConfirm(null)} onConfirm={() => { if (confirm) void execute(confirm); }}>
        {confirm?.length} test case{against !== NO_COMPARE && " × 2 phiên bản"} sẽ gọi nhà cung cấp thật và <b>có thể tốn phí</b>. Không gửi tin, không tạo đơn.
      </ConfirmDialog>
    </div>
  );
}

export function InspectorTestsPage() {
  const [scopeId, setScopeId] = useState("");
  const load = useCallback(async (signal: AbortSignal): Promise<Data> => {
    const [tests, runs, scopes] = await Promise.all([inspectorApi.tests(signal), inspectorApi.testRuns(signal), inspectorApi.scopes(signal)]);
    const scope = scopeId || scopes.items[0]?.id || "";
    return { cases: tests.items, runs: runs.items, scopes: scopes.items, scope, versions: scope ? (await inspectorApi.versions(scope, signal)).items : [] };
  }, [scopeId]);
  return <Remote load={load}>{(data, reload) => data.scope
    ? <Suite key={data.scope} data={data} reload={reload} onScope={setScopeId} />
    : <Empty>Chưa có scope prompt nào.</Empty>}</Remote>;
}
