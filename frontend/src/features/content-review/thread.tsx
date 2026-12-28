// Cột phải: hội thoại, chỉ đạo đang áp dụng và ô nhắn của chủ kênh. Chữ của AI chỉ hiện dạng chữ thuần.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import {
  AI_LABELS, LEVEL_LABELS, REVIEW_AIS, ROLE_LABELS, STEP_LABELS,
  type Finding, type ReviewAI, type ReviewTurn, type ReviewView, type TurnKind, type TurnStatus,
} from "@shared/content-review";
import type { Act } from "./api";
import { stances } from "./view";

const KIND: Record<TurnKind, string> = { write: "Viết V1", review: "Góp ý", revise: "Trả lời và sửa", check: "Kiểm lại", ask: "Trả lời bạn", say: "Ý kiến" };
const STATUS: Record<TurnStatus, [string, "default" | "info" | "error" | "warn"]> = {
  running: ["Đang chờ…", "info"], done: ["Xong", "default"], error: ["Lỗi", "error"], interrupted: ["Đã dừng", "warn"], stale: ["Chỉ để tham khảo", "warn"],
};

export function Thread({ view, act, onQuote }: { view: ReviewView; act: Act; onQuote: (quote: string) => void }) {
  const open = view.session.status === "open";
  const list = useRef<HTMLDivElement>(null);
  // Lượt mới nằm cuối: cuộn xuống để thấy ngay.
  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [view.turns.length]);
  return (
    <Card className="grid gap-3">
      <h3 className="m-0 text-sm font-semibold">Cuộc tranh luận</h3>
      <ul className="m-0 grid list-none gap-1.5 p-0" aria-label="Ý của từng AI">
        {stances(view).map(({ role, ai, text, tone }) => (
          <li key={role} className="flex flex-wrap items-center gap-1.5 text-sm">
            <b>{AI_LABELS[ai]}</b>
            <span className="text-xs text-muted-foreground">{ROLE_LABELS[role]}</span>
            <Badge variant={tone}>{text}</Badge>
          </li>
        ))}
      </ul>
      <div ref={list} className="grid max-h-[32rem] content-start gap-2 overflow-y-auto pr-1" tabIndex={0} role="region" aria-label="Lịch sử tranh luận">
        {!view.turns.length && <p className="m-0 text-sm text-muted-foreground">Chưa có lượt nào.</p>}
        {view.turns.map((turn) => turn.author === "owner"
          ? <OwnerTurn key={turn.id} turn={turn} />
          : <AiTurn key={turn.id} turn={turn} view={view} act={act} onQuote={onQuote} />)}
      </div>
      {view.session.directives.map((d) => (
        <div key={d.id} className="flex items-start justify-between gap-2 rounded-lg border border-primary/25 bg-primary-soft px-2.5 py-1.5 text-[13px]">
          <span className="min-w-0 break-words"><b>Chỉ đạo:</b> {d.text}</span>
          {open && <Button size="sm" variant="ghost" onClick={() => act({ type: "direct", withdraw: d.id })}>Rút lại</Button>}
        </div>
      ))}
      {view.session.status !== "cancelled" && <SayBox running={view.running} act={act} />}
    </Card>
  );
}

function OwnerTurn({ turn }: { turn: ReviewTurn }) {
  return (
    <div className="ml-8 rounded-xl border border-primary/25 bg-primary-soft px-3 py-2 text-sm">
      <p className="m-0 text-xs font-semibold text-accent">Bạn · Chủ tọa{turn.kind === "ask" ? " · hỏi" : ""}</p>
      <p className="m-0 whitespace-pre-wrap break-words">{turn.reply}</p>
    </div>
  );
}

function AiTurn({ turn, view, act, onQuote }: { turn: ReviewTurn; view: ReviewView; act: Act; onQuote: (quote: string) => void }) {
  const { session } = view;
  const ai = turn.author as ReviewAI;
  const [label, variant] = STATUS[turn.status];
  const current = turn.step === session.step && turn.versionId === session.steps[session.step].versionId;
  const canPaste = current && session.status === "open" && ["error", "interrupted", "stale"].includes(turn.status);
  const plain = turn.kind === "ask" || turn.kind === "write";
  return (
    <div className="grid gap-1.5 rounded-xl border border-border border-l-[3px] border-l-info bg-card px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <b>{AI_LABELS[ai]}</b>
        <span className="text-xs text-muted-foreground">{turn.role && ROLE_LABELS[turn.role]} · {KIND[turn.kind]} · {STEP_LABELS[turn.step]}{turn.round ? `, vòng ${turn.round}` : ""}</span>
        <Badge variant={variant}>{label}</Badge>
      </div>
      {turn.error && <p className="m-0 break-words text-destructive">{turn.error}</p>}
      {plain && turn.reply && <p className="m-0 whitespace-pre-wrap break-words">{turn.reply}</p>}
      {!plain && turn.status === "done" && (turn.kind === "review" || turn.kind === "check") && !turn.findings.length && (
        <p className="m-0 text-muted-foreground">Không thấy ý nào cần sửa.</p>
      )}
      {turn.findings.map((finding) => (
        <FindingCard key={finding.id} finding={finding} verdict={session.rulings[finding.id]} canRule={session.status === "open"} act={act} onQuote={onQuote} />
      ))}
      {turn.responses.map((r, i) => (
        <p key={`${r.id}-${i}`} className="m-0 break-words text-muted-foreground">
          <b>{r.decision === "accept" ? "Nhận" : "Bác"}:</b> {view.turns.flatMap((t) => t.findings).find((f) => f.id === r.id)?.reason ?? "một ý kiến"} — {r.reason}
        </p>
      ))}
      {!plain && turn.reply && turn.status !== "done" && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Chữ AI trả về</summary>
          <p className="m-0 whitespace-pre-wrap break-words text-xs">{turn.reply}</p>
        </details>
      )}
      {canPaste && <PasteBox turn={turn} act={act} />}
    </div>
  );
}

function FindingCard({ finding, verdict, canRule, act, onQuote }: { finding: Finding; verdict?: "accept" | "reject"; canRule: boolean; act: Act; onQuote: (quote: string) => void }) {
  const rule = (next: "accept" | "reject") => act({ type: "rule", findingId: finding.id, verdict: verdict === next ? null : next });
  return (
    <div className="grid gap-1 rounded-lg bg-muted-soft p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={finding.level === "block" ? "error" : finding.level === "fix" ? "warn" : "info"}>{LEVEL_LABELS[finding.level]}</Badge>
        {!finding.quoteOk && <span className="text-xs text-muted-foreground">Câu trích không khớp bản, không dùng để tự sửa</span>}
      </div>
      {finding.quote && (
        <button type="button" className="cursor-pointer break-words text-left italic underline decoration-dotted underline-offset-2" onClick={() => onQuote(finding.quote)}>“{finding.quote}”</button>
      )}
      <p className="m-0 break-words">{finding.reason}</p>
      {finding.suggestion && <p className="m-0 break-words text-muted-foreground">Đề xuất: {finding.suggestion}</p>}
      {canRule && (
        <div className="flex gap-1.5">
          <Button size="sm" variant={verdict === "accept" ? "default" : "outline"} aria-pressed={verdict === "accept"} onClick={() => rule("accept")}>Đồng ý</Button>
          <Button size="sm" variant={verdict === "reject" ? "default" : "outline"} aria-pressed={verdict === "reject"} onClick={() => rule("reject")}>Bác</Button>
        </div>
      )}
    </div>
  );
}

function PasteBox({ turn, act }: { turn: ReviewTurn; act: Act }) {
  const [text, setText] = useState("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(turn.prompt); toast("Đã sao chép lời gửi"); }
    catch { toast("Không sao chép được, mở “Xem lời gửi” rồi chép tay"); }
  };
  return (
    <details>
      <summary className="cursor-pointer text-xs font-semibold text-primary">Làm tay lượt này</summary>
      <div className="mt-2 grid gap-2">
        <div><Button size="sm" onClick={copy}>Sao chép lời gửi</Button></div>
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Xem lời gửi</summary>
          <p className="m-0 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-xs">{turn.prompt}</p>
        </details>
        <Textarea aria-label="Dán câu trả lời của AI" rows={4} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} />
        <div><Button size="sm" variant="default" disabled={!text.trim()} onClick={async () => { if (await act({ type: "paste", turnId: turn.id, text })) setText(""); }}>Nhận câu trả lời</Button></div>
      </div>
    </details>
  );
}

function SayBox({ running, act }: { running: boolean; act: Act }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"say" | "ask" | "direct">("say");
  const [ai, setAi] = useState<ReviewAI>("claude");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const sent = text;
    // Chữ gõ thêm trong lúc chờ gửi thì giữ lại.
    if (await act(kind === "ask" ? { type: "ask", ai, text } : { type: kind, text })) setText((now) => (now === sent ? "" : now));
    setBusy(false);
  };
  return (
    <form className="grid gap-2" onSubmit={submit}>
      <label className="text-sm font-semibold">Bạn · Chủ tọa
        <Textarea className="mt-1 min-h-0 font-normal" rows={2} maxLength={2000} placeholder="Nêu ý kiến, hỏi một AI hoặc ra chỉ đạo" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {running && kind === "direct" && <p className="m-0 text-xs text-warning">Đang có lượt chạy: ra chỉ đạo bây giờ thì kết quả đó chỉ còn để tham khảo.</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Select aria-label="Loại tin nhắn" className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as "say" | "ask" | "direct")}>
            <option value="say">Ý kiến</option>
            <option value="ask">Hỏi một AI (1 lượt)</option>
            <option value="direct">Chỉ đạo</option>
          </Select>
          {kind === "ask" && (
            <Select aria-label="AI được hỏi" className="w-auto" value={ai} onChange={(e) => setAi(e.target.value as ReviewAI)}>
              {REVIEW_AIS.map((a) => <option key={a} value={a}>{AI_LABELS[a]}</option>)}
            </Select>
          )}
        </div>
        <Button type="submit" variant="default" size="sm" disabled={busy || !text.trim()}>Gửi</Button>
      </div>
    </form>
  );
}
