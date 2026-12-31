import { useCallback, useEffect, useState } from "react";
import { REFRESH_EVENT } from "@/dashboard/badge-events";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { FieldFilter, FieldTag, matchesField } from "@/dashboard/field-tag";
import { CARE_EVENT, refreshBadges } from "@/dashboard/badge-events";
import type { CareMode } from "@/dashboard/types";
import { LoadFailed } from "@/shared/ui/load-failed";
import { isPosting } from "./facebook-row";
import { PostDetails, type PostItem } from "./post-details";
import { dateTime } from "@/shared/lib/time";

const HINT: Record<CareMode, string> = {
  manual: "Bạn tự trả lời và đăng. AI không soạn sẵn, không gửi gì.",
  review: "AI soạn sẵn câu trả lời, bài, tin chăm khách. Không gì được gửi khi bạn chưa bấm Duyệt.",
  "automatic": "AI tự gửi câu trả lời có trong tài liệu, trong giới hạn mỗi ngày. Khiếu nại, mặc cả và câu chưa có tài liệu vẫn chờ bạn.",
};
const KIND: Record<string, string> = { agent: "Trợ lý AI", post: "Bài viết", outreach: "Chăm khách", inbox: "Hộp thư" };
interface Item extends PostItem { kind: string; title: string; text: string; note?: string; at?: string; sources?: string[]; auto?: boolean; fieldId?: string }
interface Data { items: Item[]; mode: CareMode; label: string }

/** Everything the AI drafted that waits for the owner's OK before it is sent. */
export function ApprovalsTab() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [bulk, setBulk] = useState(false);
  const [field, setField] = useState("all");
  const [edits, setEdits] = useState<Record<string, string>>({}); // owner's rewording, kept here so "approve all" sends it too
  const load = useCallback(async () => {
    try { setData(await api<Data>("GET", "/api/approvals")); setError(""); } catch (e) { setError((e as Error).message); }
    refreshBadges();
  }, []);
  useEffect(() => {
    void load();
    // Mode switched in the top bar, "Làm mới", or coming back to the window: stale cards cause double sends.
    const events = [CARE_EVENT, REFRESH_EVENT, "focus"];
    for (const name of events) window.addEventListener(name, load);
    return () => { for (const name of events) window.removeEventListener(name, load); };
  }, [load]);

  const changing = !!data?.items.some((it) => it.makingImages || isPosting(it.facebook));
  useEffect(() => {
    if (!changing) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [changing, load]);

  if (!data) return error ? <LoadFailed error={error} retry={load} /> : null;

  // The edited text is sent only for items that show a textarea; returns whether the item was handled.
  const decide = async (item: Item, action: "ok" | "reject", text?: string) => {
    try { await api("POST", `/api/approvals/${encodeURIComponent(item.id)}/${action}`, action === "ok" && text !== undefined ? { text } : {}); return true; }
    catch (e) { toast((e as Error).message); return false; }
  };
  const shown = data.items.filter((it) => matchesField(field, it));
  // Bài chỉ đăng tay hoặc thiếu tệp không duyệt hàng loạt được. Chỉ duyệt mục đang hiện.
  const ready = shown.filter((it) => canApprove(it) && !blocked(it));
  const approveAll = async () => {
    const kinds = new Map<string, number>();
    for (const item of ready) kinds.set(KIND[item.kind] || item.kind, (kinds.get(KIND[item.kind] || item.kind) ?? 0) + 1);
    if (!confirm(`Duyệt ${ready.length} mục (${[...kinds].map(([k, c]) => `${c} ${k.toLowerCase()}`).join(", ")})? Duyệt là gửi đi.`)) return;
    setBulk(true);
    let n = 0, failed = 0;
    for (const item of ready) if (await decide(item, "ok", isEditable(item) ? edits[item.id] ?? item.text : undefined)) n++; else failed++;
    toast(failed ? `Đã duyệt ${n} mục, lỗi ${failed} mục (còn lại trong danh sách)` : `Đã duyệt ${n} mục`);
    setBulk(false);
    await load();
  };

  return (
    <div className="grid gap-3.5">
      {error && <LoadFailed error={error} retry={load} />}
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-muted-foreground"><b className="font-semibold text-foreground">{data.label}.</b> {HINT[data.mode]}</p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <FieldFilter value={field} onChange={setField} />
          {ready.length > 1 && <Button size="sm" disabled={bulk} onClick={approveAll}>Duyệt tất cả ({ready.length})</Button>}
        </div>
      </div>
      {shown.length ? shown.map((it) => (
        <ApprovalCard key={it.id} item={it} onReload={load} text={edits[it.id] ?? it.text} onText={(t) => setEdits({ ...edits, [it.id]: t })} onDecide={async (action, text) => { if (await decide(it, action, text)) { toast(action === "ok" ? "Đã duyệt" : "Đã bỏ qua"); await load(); } }} />
      )) : <div className="py-8 text-center text-muted-foreground">{data.items.length ? "Không có gì chờ duyệt ở lĩnh vực này." : "Không có gì chờ duyệt. Khi AI soạn câu trả lời, bài viết hay tin chăm khách, chúng sẽ hiện ở đây trước khi gửi."}</div>}
    </div>
  );
}

const canApprove = (it: Item) => it.approvable !== false;
const blocked = (it: Item) => !!it.makingImages || !!it.mediaProblem;

// Agent replies shown as plain text unless they are a quoted reply to a customer (those the owner may reword).
const isEditable = (it: Item) => it.kind === "post" ? it.editable !== false : !(it.kind === "agent" && !/^".*"$/.test(it.text) && it.title !== "Trả lời khách");

// Bài có Facebook thì duyệt ngay trên dòng Facebook, vì phải chọn hẹn giờ hay đăng ngay.
const approvesInFooter = (it: Item) => canApprove(it) && !it.facebook;
const waitingCount = (it: Item) => it.manual?.filter((m) => !m.doneAt).length ?? 0;
/** Facebook đã duyệt thì bỏ qua chỉ còn bỏ các kênh đăng tay. */
const skipsManualOnly = (it: Item) => !!it.facebook && !canApprove(it) && waitingCount(it) > 0;

function ApprovalCard({ item: it, text, onReload, onText, onDecide }: { item: Item; text: string; onReload: () => Promise<void>; onText: (t: string) => void; onDecide: (action: "ok" | "reject", text?: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const act = async (action: "ok" | "reject") => { setBusy(true); await onDecide(action, isEditable(it) ? text : undefined); setBusy(false); };
  const body = isEditable(it) ? <Textarea rows={3} aria-label={`Nội dung: ${it.title}`} value={text} onChange={(e) => onText(e.target.value)} /> : <div className="whitespace-pre-wrap break-words">{it.text}</div>;
  // Đang chỉ bỏ kênh đăng tay thì nút nằm cạnh "Đã đăng", còn bỏ cả mục thì ở chân thẻ.
  const besidePosted = skipsManualOnly(it);
  const skip = <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("reject")}>{besidePosted && waitingCount(it) > 1 ? "Bỏ qua mọi kênh còn chờ" : "Bỏ qua"}</Button>;
  return (
    <Card className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2"><Badge variant="info">{KIND[it.kind] || it.kind}</Badge><b>{it.title}</b><FieldTag fieldId={it.fieldId} /><span className="text-muted-foreground">{it.at ? dateTime(it.at) : ""}</span></div>
      {it.note && <div className="rounded-lg bg-warning-soft px-3 py-1.5 text-[13px]">{it.note}</div>}
      {it.kind === "post" ? <PostDetails item={it} fieldId={it.fieldId} text={isEditable(it) ? text : it.text} onReload={onReload} skip={besidePosted && skip}>{body}</PostDetails> : body}
      {it.kind === "inbox" && <div className="break-words text-[12px] text-muted-foreground">{it.sources?.length ? `Theo tài liệu: ${it.sources.join(", ")}` : it.auto ? "Lời chào, không cần tài liệu" : "Chưa có trong tài liệu, cần bạn xem"}</div>}
      {!besidePosted && <div className="flex justify-end gap-1.5">{skip}{approvesInFooter(it) && <Button size="sm" variant="default" disabled={busy || blocked(it)} onClick={() => act("ok")}>Duyệt & gửi</Button>}</div>}
    </Card>
  );
}
