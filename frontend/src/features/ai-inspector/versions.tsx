import { useCallback, useState } from "react";
import type { PromptScope, PromptVersion } from "@shared/ai-inspector";
import { ApiError } from "@/shared/lib/http";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { inspectorApi } from "./api";
import { diffLines, textSnapshot, versionSnapshot } from "./compare";
import { DiffView } from "./diff-view";
import { fmtNumber, fmtTime } from "./format";
import { Code, ConfirmDialog, Empty, Failure, goToPage, Remote } from "./parts";
import { canEditScope } from "./playground-draft";
import { seedPlayground, setCompareSide } from "./store";

/** `id` null = nháp mới chưa lưu. */
interface Editing { id: string | null; fingerprint: string; parentId: string | null; content: string; summary: string }
type Action = { kind: "publish" | "restore"; version: PromptVersion };

const shortPrint = (fingerprint: string) => fingerprint.slice(0, 12);

function History({ scope, versions, reload }: { scope: PromptScope; versions: PromptVersion[]; reload: () => Promise<void> }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<string | null>(null);
  const editable = canEditScope(scope);
  const number = (id: string | null) => versions.find((v) => v.id === id)?.version;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setConflict(null);
    try { await work(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(e.message);
      else setError((e as Error).message);
    } finally { setBusy(false); }
  };
  const save = () => attempt(async () => {
    if (!editing) return;
    const body = { content: editing.content, changeSummary: editing.summary.trim() };
    const saved = editing.id
      ? await inspectorApi.updateVersion(editing.id, { ...body, expectedFingerprint: editing.fingerprint })
      : await inspectorApi.createVersion(scope.id, { ...body, ...(editing.parentId && { parentVersionId: editing.parentId }) });
    setEditing({ ...editing, id: saved.id, fingerprint: saved.fingerprint });
    toast("Đã lưu nháp");
    await reload();
  });
  const apply = ({ kind, version }: Action) => attempt(async () => {
    if (kind === "publish") await inspectorApi.publishVersion(version.id, scope.liveFingerprint, version.fingerprint);
    else await inspectorApi.restoreVersion(version.id, scope.liveFingerprint);
    setEditing(null);
    toast(kind === "publish" ? `Đã phát hành v${version.version}` : `Đã khôi phục từ v${version.version}`);
    await reload();
  });
  // Sau xung đột: tải lại rồi lấy fingerprint mới của nháp, giữ nguyên chữ người dùng đang gõ.
  const refresh = () => attempt(async () => {
    const latest = (await inspectorApi.versions(scope.id)).items;
    if (editing?.id) {
      const server = latest.find((v) => v.id === editing.id && v.status === "draft");
      setEditing({ ...editing, id: server?.id ?? null, fingerprint: server?.fingerprint ?? "" });
      if (server) setViewing(server.id);
    }
    await reload();
  });
  const edit = (from: PromptVersion | null) => {
    setConflict(null);
    setError("");
    setEditing(from?.status === "draft"
      ? { id: from.id, fingerprint: from.fingerprint, parentId: from.parentVersionId, content: from.content, summary: from.changeSummary }
      : { id: null, fingerprint: "", parentId: from?.id ?? scope.currentVersionId, content: from?.content ?? scope.liveContent, summary: "" });
  };
  const compare = (version: PromptVersion) => {
    setCompareSide("a", textSnapshot(`${scope.label} — đang chạy thật`, scope.liveContent, "Cấu hình đang chạy"));
    setCompareSide("b", versionSnapshot(version));
    goToPage("ai-inspector:compare");
  };
  const tryOut = (version: PromptVersion) => {
    seedPlayground({ scope: scope.id, override: { persona: version.content } });
    goToPage("ai-inspector:playground");
  };
  const viewed = versions.find((v) => v.id === viewing);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-foreground">{scope.description} Đang chạy: <code title={scope.liveFingerprint}>{shortPrint(scope.liveFingerprint)}</code>.</p>
      {!editable && <Alert variant="info" className="my-0">Scope này chỉ xem, không sửa được tại đây.</Alert>}
      {conflict !== null && (
        <Alert variant="error" className="my-0 flex flex-wrap items-center justify-between gap-2">
          <span>Đã có người sửa trước nên chưa ghi gì: {conflict}</span>
          <Button size="sm" disabled={busy} onClick={() => void refresh()}>Tải lại</Button>
        </Alert>
      )}
      {error && <Failure message={error} />}

      {editable && !editing && <div><Button variant="default" onClick={() => edit(null)}>Soạn nháp mới</Button></div>}
      {editable && editing && (
        <Card>
          <h2 className="text-[13px] font-semibold">{editing.id ? `Sửa nháp v${number(editing.id) ?? ""}` : "Nháp mới"}</h2>
          <p className="text-[12px] text-muted-foreground">Nháp không ảnh hưởng bot đang chạy cho tới khi phát hành.</p>
          <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Field label={`Nội dung (${fmtNumber(editing.content.length)}/${fmtNumber(scope.maxLength)} ký tự)`}>
              <Textarea required className="min-h-[180px]" maxLength={scope.maxLength} value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
            </Field>
            <Field label="Tóm tắt thay đổi"><Input required maxLength={200} value={editing.summary} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} /></Field>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="submit" variant="default" disabled={busy}>{busy ? "Đang lưu…" : "Lưu nháp"}</Button>
              <Button onClick={() => setEditing(null)}>Đóng trình soạn</Button>
            </div>
          </form>
        </Card>
      )}

      {!versions.length && <Empty>Scope này chưa có phiên bản nào.</Empty>}
      <ol className="flex flex-col gap-2" aria-label="Lịch sử phiên bản">
        {[...versions].sort((x, y) => y.version - x.version).map((v) => {
          const live = v.id === scope.currentVersionId;
          return (
            <li key={v.id} className="rounded-xl border bg-card px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b>v{v.version}</b>
                <Badge variant={v.status === "draft" ? "warn" : "default"}>{v.status === "draft" ? "Nháp" : "Đã phát hành"}</Badge>
                {live && <Badge variant="ok">Đang chạy</Badge>}
                <span className="min-w-0 break-words">{v.changeSummary || "Không có tóm tắt"}</span>
              </div>
              <p className="mt-1 break-words text-[12px] text-muted-foreground">
                {v.createdBy} · {fmtTime(v.createdAt)} · {number(v.parentVersionId) === undefined ? "không có bản cha" : `từ v${number(v.parentVersionId)}`} · <code title={v.fingerprint}>{shortPrint(v.fingerprint)}</code>
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button size="sm" aria-expanded={viewing === v.id} onClick={() => setViewing(viewing === v.id ? null : v.id)}>Xem v{v.version}</Button>
                <Button size="sm" onClick={() => compare(v)}>So sánh</Button>
                <Button size="sm" onClick={() => tryOut(v)}>Thử trong Playground</Button>
                {editable && <Button size="sm" onClick={() => edit(v)}>{v.status === "draft" ? "Sửa nháp" : "Soạn nháp từ bản này"}</Button>}
                {editable && v.status === "draft" && <Button size="sm" variant="default" disabled={busy} onClick={() => setAction({ kind: "publish", version: v })}>Phát hành…</Button>}
                {editable && v.status === "published" && !live && <Button size="sm" disabled={busy} onClick={() => setAction({ kind: "restore", version: v })}>Khôi phục…</Button>}
              </div>
              {viewed?.id === v.id && (
                <div className="mt-2">
                  {v.status === "published" && <p className="mb-1 text-[12px] text-muted-foreground">Bản đã phát hành chỉ đọc.</p>}
                  <Code>{v.content}</Code>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <ConfirmDialog open={action !== null} title={action?.kind === "restore" ? `Khôi phục v${action.version.version}?` : `Phát hành v${action?.version.version ?? ""}?`}
        confirmLabel={action?.kind === "restore" ? "Khôi phục" : "Phát hành"} onClose={() => setAction(null)} onConfirm={() => { if (action) void apply(action); }}>
        <p className="mb-2">Bot sẽ dùng nội dung này <b>ngay cho các tin mới</b>. {action?.kind === "restore" && "Một phiên bản mới được tạo từ bản cũ, lịch sử giữ nguyên."}</p>
        {action && <DiffView rows={diffLines(scope.liveContent, action.version.content)} label="Đang chạy so với bản sắp phát hành" />}
      </ConfirmDialog>
    </div>
  );
}

export function InspectorVersionsPage() {
  const [scopeId, setScopeId] = useState("");
  const load = useCallback(async (signal: AbortSignal) => {
    const scopes = (await inspectorApi.scopes(signal)).items;
    const scope = scopes.find((s) => s.id === scopeId) ?? scopes[0];
    return { scopes, scope, versions: scope ? (await inspectorApi.versions(scope.id, signal)).items : [] };
  }, [scopeId]);
  return (
    <Remote load={load}>{({ scopes, scope, versions }, reload) => scope ? (
      <div className="flex flex-col gap-3">
        <Field label="Scope prompt" className="mt-0 max-w-md"><Select value={scope.id} onChange={(e) => setScopeId(e.target.value)}>{scopes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <History key={scope.id} scope={scope} versions={versions} reload={reload} />
      </div>
    ) : <Empty>Chưa có scope prompt nào.</Empty>}</Remote>
  );
}
