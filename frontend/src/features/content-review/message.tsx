// Từng tin nhắn trong khung chat của nhóm. Chữ của AI chỉ hiện dạng chữ thuần.
import { useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import {
  AI_LABELS, LEVEL_LABELS, OWNER_LABEL, ROLE_LABELS, STEP_LABELS, versionText,
  type Directive, type Finding, type ReviewAI, type ReviewTurn, type ReviewVersion, type ReviewView, type Role, type TurnKind, type TurnStatus,
} from "@shared/content-review";
import type { Act } from "./api";
import { chatMessage } from "./view";
import { timeOfDay } from "@/shared/lib/time";

const WORKING: Record<TurnKind, string> = { write: "đang viết bài", review: "đang đọc bài", revise: "đang sửa bài", check: "đang xem lại bản mới", upgrade: "đang nâng bản", compare: "đang chấm hai bản", ask: "đang trả lời", say: "" };
const PROBLEM: Partial<Record<TurnStatus, [string, "error" | "warn"]>> = { error: ["Gặp lỗi", "error"], interrupted: ["Đã dừng", "warn"], stale: ["Chỉ để tham khảo", "warn"] };
const AVATAR: Record<Role, [string, string]> = {
  maker: ["ND", "bg-info-soft text-info"], audience: ["KH", "bg-warning-soft text-warning"], critic: ["KD", "bg-foreground text-card"],
};

/** Tên người dùng thấy: tên vai trước, tên AI chỉ để biết ai đứng sau. */
export function Avatar({ role }: { role: Role }) {
  const [text, tone] = AVATAR[role];
  return <span aria-hidden="true" className={cn("grid size-8 flex-none place-items-center rounded-full text-[11px] font-bold", tone)}>{text}</span>;
}

const bubble = "w-fit max-w-full rounded-2xl px-3.5 py-2 text-sm leading-relaxed";
const theirs = cn(bubble, "rounded-tl-md bg-muted");

/** Tin của đồng nghiệp: nằm bên trái, có ảnh đại diện. */
function Incoming({ role, ai, at, children }: { role: Role; ai: ReviewAI; at: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 pr-2 sm:pr-10">
      <Avatar role={role} />
      <div className="grid min-w-0 flex-1 justify-items-start gap-1">
        <p className="m-0 text-xs text-muted-foreground"><b className="text-foreground">{ROLE_LABELS[role]}</b> · {AI_LABELS[ai]} · {timeOfDay(at)}</p>
        {children}
      </div>
    </div>
  );
}

/** Tin của chủ kênh: nằm bên phải. */
function Outgoing({ label, at, children }: { label?: string; at: string; children: ReactNode }) {
  return (
    <div className="ml-auto grid max-w-[85%] justify-items-end gap-1">
      <p className="m-0 text-xs text-muted-foreground"><b className="text-foreground">Bạn · {OWNER_LABEL}</b>{label && ` · ${label}`} · {timeOfDay(at)}</p>
      {children}
    </div>
  );
}
const mine = cn(bubble, "m-0 whitespace-pre-wrap break-words rounded-tr-md bg-primary text-primary-foreground");

export function DirectiveMessage({ directive, open, act }: { directive: Directive; open: boolean; act: Act }) {
  return (
    <Outgoing label="chỉ đạo" at={directive.at}>
      <p className={mine}>{directive.text}</p>
      {open && <Button size="sm" variant="ghost" onClick={() => act({ type: "direct", withdraw: directive.id })}>Rút lại chỉ đạo</Button>}
    </Outgoing>
  );
}

/** Bản viết gửi vào nhóm như một tệp đính kèm. */
export function VersionMessage({ version, view, onShow }: { version: ReviewVersion; view: ReviewView; onShow: (versionId: string) => void }) {
  const { session } = view;
  const current = session.steps[version.step].versionId === version.id;
  const file = (
    <div className="grid w-full max-w-md gap-1.5 rounded-2xl border border-border bg-card p-3 text-sm">
      <p className="m-0 flex flex-wrap items-center gap-1.5 font-semibold"><Icon name="edit" className="size-4" />{STEP_LABELS[version.step]} V{version.n}{current && <Badge variant="ok">Đang xét</Badge>}</p>
      <p className="m-0 line-clamp-3 whitespace-pre-line break-words text-muted-foreground">{versionText(version.step, version.content)}</p>
      {version.step === session.step && <div><Button size="sm" onClick={() => onShow(version.id)}>Xem đầy đủ V{version.n}</Button></div>}
    </div>
  );
  if (version.author === "owner") return <Outgoing label="gửi bản viết" at={version.createdAt}>{file}</Outgoing>;
  return <Incoming role="maker" ai={version.author} at={version.createdAt}>{file}</Incoming>;
}

export function TurnMessage({ turn, view, act, onQuote }: { turn: ReviewTurn; view: ReviewView; act: Act; onQuote: (quote: string, versionId: string | null) => void }) {
  if (turn.author === "owner") return <Outgoing label={turn.kind === "ask" ? "hỏi riêng" : undefined} at={turn.createdAt}><p className={mine}>{turn.reply}</p></Outgoing>;
  const { session } = view;
  const role = turn.role ?? "maker";
  const problem = PROBLEM[turn.status];
  const current = turn.step === session.step && turn.versionId === session.steps[session.step].versionId;
  const canPaste = current && session.status === "open" && !!problem && turn.kind !== "upgrade" && turn.kind !== "compare";
  const canRule = session.status === "open" && turn.step === session.step;
  return (
    <Incoming role={role} ai={turn.author} at={turn.createdAt}>
      {turn.status === "running" && <Typing text={`${WORKING[turn.kind]}…`} />}
      {problem && <Badge variant={problem[1]}>{problem[0]}</Badge>}
      {turn.error && <p className={cn(bubble, "m-0 break-words rounded-tl-md bg-destructive-soft text-destructive")}>{turn.error}</p>}
      {(turn.status === "done" || turn.status === "stale") && <p className={cn(theirs, "m-0 whitespace-pre-wrap break-words")}>{chatMessage(turn)}</p>}
      {turn.findings.map((finding) => (
        <FindingBubble key={finding.id} finding={finding} verdict={session.rulings[finding.id]} canRule={canRule} act={act} onQuote={() => onQuote(finding.quote, turn.versionId)} />
      ))}
      {!!turn.responses.length && turn.kind !== "compare" && <Answers turn={turn} view={view} />}
      {turn.reply && turn.status !== "done" && (
        <details className="max-w-full">
          <summary className="cursor-pointer text-xs text-muted-foreground">Chữ AI trả về</summary>
          <p className="m-0 whitespace-pre-wrap break-words text-xs">{turn.reply}</p>
        </details>
      )}
      {turn.prompt && (
        <details className="w-full">
          <summary className="cursor-pointer text-xs text-muted-foreground">Xem lời gửi AI</summary>
          <p tabIndex={0} role="region" aria-label={`Lời gửi ${ROLE_LABELS[role]}`} className="m-0 mt-1.5 max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border p-3 text-xs">{turn.prompt}</p>
        </details>
      )}
      {canPaste && <PasteBox turn={turn} act={act} />}
    </Incoming>
  );
}

function Typing({ text }: { text: string }) {
  return (
    <p className={cn(theirs, "m-0 flex items-center gap-2 text-muted-foreground")}>
      <span aria-hidden="true" className="flex gap-1">
        {[0, 150, 300].map((delay) => <span key={delay} style={{ animationDelay: `${delay}ms` }} className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse" />)}
      </span>
      {text}
    </p>
  );
}

/** Một góp ý là một tin riêng, kèm câu đang nói tới như khi trả lời tin nhắn. */
function FindingBubble({ finding, verdict, canRule, act, onQuote }: { finding: Finding; verdict?: "accept" | "reject"; canRule: boolean; act: Act; onQuote: () => void }) {
  const rule = (next: "accept" | "reject") => act({ type: "rule", findingId: finding.id, verdict: verdict === next ? null : next });
  return (
    <div className={cn(theirs, "grid gap-1.5")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={finding.level === "block" ? "error" : finding.level === "fix" ? "warn" : "info"}>{LEVEL_LABELS[finding.level]}</Badge>
        {!finding.quoteOk && <span className="text-xs text-muted-foreground">Câu trích không khớp bản, không dùng để tự sửa</span>}
      </div>
      {finding.quote && (
        <button type="button" title="Xem câu này trong bài" className="cursor-pointer border-l-2 border-muted-foreground/50 pl-2 text-left text-[13px] text-muted-foreground hover:text-foreground" onClick={onQuote}>
          <span className="line-clamp-2 break-words">{finding.quote}</span>
        </button>
      )}
      <p className="m-0 break-words">{finding.reason}</p>
      {finding.suggestion && <p className="m-0 break-words"><b>Đề xuất:</b> {finding.suggestion}</p>}
      {canRule
        ? (
          <div className="flex gap-2">
            <Button size="sm" variant={verdict === "accept" ? "default" : "outline"} aria-pressed={verdict === "accept"} onClick={() => rule("accept")}>Đồng ý</Button>
            <Button size="sm" variant={verdict === "reject" ? "default" : "outline"} aria-pressed={verdict === "reject"} onClick={() => rule("reject")}>Bác</Button>
          </div>
        )
        : verdict && <p className="m-0 text-xs font-semibold text-muted-foreground">Sếp đã {verdict === "accept" ? "đồng ý" : "bác"}</p>}
    </div>
  );
}

function Answers({ turn, view }: { turn: ReviewTurn; view: ReviewView }) {
  const asked = new Map(view.turns.flatMap((t) => t.findings.map((f) => [f.id, { role: t.role, quote: f.quote }] as const)));
  return (
    <ul className={cn(theirs, "m-0 grid list-none gap-2.5")}>
      {turn.responses.map((r, i) => {
        const from = asked.get(r.id);
        return (
          <li key={`${r.id}-${i}`} className="grid gap-0.5">
            {from && (
              <span className="line-clamp-1 border-l-2 border-muted-foreground/50 pl-2 text-[13px] text-muted-foreground">
                {from.role && `${ROLE_LABELS[from.role]}: `}{from.quote}
              </span>
            )}
            <span className="break-words"><b className={r.decision === "accept" ? "text-accent" : "text-destructive"}>{r.decision === "accept" ? "Nhận" : "Không nhận"}.</b> {r.reason}</span>
          </li>
        );
      })}
    </ul>
  );
}

function PasteBox({ turn, act }: { turn: ReviewTurn; act: Act }) {
  const [text, setText] = useState("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(turn.prompt); toast("Đã sao chép lời gửi"); }
    catch { toast("Không sao chép được, mở “Xem lời gửi AI” rồi chép tay"); }
  };
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-xs font-semibold text-primary">Làm tay lượt này</summary>
      <div className="mt-2 grid gap-2">
        <div><Button size="sm" onClick={copy}>Sao chép lời gửi</Button></div>
        <Textarea aria-label="Dán câu trả lời của AI" rows={4} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} />
        <div><Button size="sm" variant="default" disabled={!text.trim()} onClick={async () => { if (await act({ type: "paste", turnId: turn.id, text })) setText(""); }}>Nhận câu trả lời</Button></div>
      </div>
    </details>
  );
}
