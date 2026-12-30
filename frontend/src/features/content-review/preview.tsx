// Cột phải: phân công, bản đang xét, khóa đoạn và tự sửa.
import { useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { AI_LABELS, REVIEW_AIS, ROLE_LABELS, ROLES, STEP_LABELS, versionText, type PlanFields, type ReviewAI, type ReviewView, type Step } from "@shared/content-review";
import type { Act } from "./api";
import { PlanInputs } from "./open-form";
import { currentVersion, splitQuote } from "./view";

export function Crew({ view, act }: { view: ReviewView; act: Act }) {
  const { session } = view;
  const state = session.steps[session.step];
  const locked = session.status !== "open" || state.status === "locked";
  return (
    <Card className="grid gap-2">
      <h3 className="m-0 text-sm font-semibold">Phân công ở bước {STEP_LABELS[session.step]}</h3>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
        {ROLES.map((role) => (
          <Field key={role} className="mt-0" label={ROLE_LABELS[role]}>
            <Select value={state.seats[role]} disabled={locked} onChange={(e) => act({ type: "seats", role, ai: e.target.value as ReviewAI })}>
              {REVIEW_AIS.map((ai) => <option key={ai} value={ai}>{AI_LABELS[ai]}</option>)}
            </Select>
          </Field>
        ))}
      </div>
      <p className="m-0 text-xs text-muted-foreground">Đổi người là hai AI hoán chỗ và bước này chạy lại từ đầu; lượt đã dùng không hoàn lại.</p>
    </Card>
  );
}

function Highlighted({ text, quote }: { text: string; quote: string }) {
  const parts = splitQuote(text, quote);
  if (!parts) return <>{text}</>;
  return <>{parts[0]}<mark className="rounded bg-warning-soft px-0.5 text-foreground">{parts[1]}</mark>{parts[2]}</>;
}

/** `shownId`: bản đang mở xem, `null` là bản đang xét. */
export function Preview({ view, act, quote, shownId, onShow }: { view: ReviewView; act: Act; quote: string; shownId: string | null; onShow: (versionId: string | null) => void }) {
  const { session } = view;
  const step = session.step;
  const state = session.steps[step];
  const current = currentVersion(view);
  const versions = view.versions.filter((v) => v.step === step);
  const [compare, setCompare] = useState(false);
  const shown = versions.find((v) => v.id === shownId) ?? current;
  const before = shown && versions.filter((v) => v.n < shown.n).at(-1);
  const locked = session.status !== "open" || state.status === "locked";
  const planLocked = session.steps.plan.status === "locked" ? currentVersion(view, "plan") : undefined;

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-semibold">{STEP_LABELS[step]}</h3>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Phiên bản">
          {versions.map((v) => (
            <Button key={v.id} size="sm" variant={shown?.id === v.id ? "default" : "ghost"} aria-pressed={shown?.id === v.id} onClick={() => onShow(v.id)}>
              V{v.n} · {v.author === "owner" ? "Bạn" : AI_LABELS[v.author]}
            </Button>
          ))}
          {before && <Button size="sm" aria-pressed={compare} onClick={() => setCompare(!compare)}>So sánh</Button>}
        </div>
      </div>
      {!shown && <p className="m-0 text-sm text-muted-foreground">Chưa có bản viết. Chạy vòng góp ý để Chuyên viên nội dung viết, hoặc tự viết bên dưới.</p>}
      {shown && (
        <div className={compare && before ? "grid gap-2 md:grid-cols-2" : "grid"}>
          {compare && before && (
            <div className="min-w-0 rounded-lg border border-border bg-muted-soft p-3">
              <Badge>V{before.n} · bản trước</Badge>
              <p className="m-0 mt-2 whitespace-pre-wrap break-words text-sm">{versionText(step, before.content)}</p>
            </div>
          )}
          <div className="min-w-0 rounded-lg border border-border p-3">
            <Badge variant={shown.id === current?.id ? "ok" : "default"}>V{shown.n} {shown.id === current?.id ? "· đang xét" : "· chỉ xem"}</Badge>
            <p className="m-0 mt-2 whitespace-pre-wrap break-words text-sm"><Highlighted text={versionText(step, shown.content)} quote={quote} /></p>
          </div>
        </div>
      )}
      {shown && current && shown.id !== current.id && !locked && (
        <div><Button size="sm" variant="default" onClick={async () => { if (await act({ type: "choose", versionId: shown.id })) onShow(null); }}>Dùng V{shown.n}</Button></div>
      )}
      {!locked && <Editor key={`edit-${step}`} step={step} content={current?.content} act={act} onSaved={() => onShow(null)} />}
      {!locked && current && <Protected key={step} passages={state.protected} act={act} />}
      {step === "content" && planLocked && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Kế hoạch đã chốt</summary>
          <p className="m-0 mt-2 whitespace-pre-wrap break-words">{versionText("plan", planLocked.content)}</p>
        </details>
      )}
    </Card>
  );
}

function Editor({ step, content, act, onSaved }: { step: Step; content?: string; act: Act; onSaved: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanFields | null>(null);
  // Bản lúc mở ô soạn: AI ra bản mới giữa chừng thì giữ chữ đang gõ và báo cho biết.
  const [base, setBase] = useState<string>();
  const close = () => { setDraft(null); setPlan(null); };
  const save = async () => {
    const ok = await act(plan ? { type: "edit", plan } : { type: "edit", content: draft ?? "" });
    if (ok) { close(); onSaved(); }
  };
  if (draft === null && !plan) {
    return (
      <div>
        <Button size="sm" onClick={() => { setBase(content); if (step === "plan") setPlan(JSON.parse(content ?? "{}") as PlanFields); else setDraft(content ?? ""); }}>
          {content ? "Tự sửa bản đang xét" : "Tự viết bản đầu"}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      {plan
        ? <div><PlanInputs plan={plan} onChange={setPlan} /></div>
        : <Textarea aria-label="Nội dung bản sửa" rows={10} maxLength={10000} value={draft ?? ""} onChange={(e) => setDraft(e.target.value)} />}
      {base !== content && <p className="m-0 text-xs text-warning" role="status">Bản đang xét đã đổi từ lúc bạn mở ô này. Lưu thì chữ của bạn thành bản mới nhất.</p>}
      <div className="flex gap-1.5">
        <Button size="sm" variant="default" onClick={save}>Lưu thành bản mới</Button>
        <Button size="sm" variant="ghost" onClick={close}>Thôi</Button>
      </div>
    </div>
  );
}

function Protected({ passages, act }: { passages: string[]; act: Act }) {
  const [passage, setPassage] = useState("");
  return (
    <div className="grid gap-1.5">
      <form className="flex gap-1.5" onSubmit={async (e) => { e.preventDefault(); if (passage.trim() && await act({ type: "protect", text: passage })) setPassage(""); }}>
        <Input aria-label="Đoạn cần giữ nguyên" placeholder="Chép đoạn cần giữ nguyên" maxLength={2000} value={passage} onChange={(e) => setPassage(e.target.value)} />
        <Button type="submit" size="sm">Khóa đoạn</Button>
      </form>
      {passages.map((text) => (
        <div key={text} className="flex items-start justify-between gap-2 rounded-lg bg-muted-soft px-2.5 py-1.5 text-[13px]">
          <span className="min-w-0 break-words">Giữ nguyên: “{text}”</span>
          <Button size="sm" variant="ghost" onClick={() => act({ type: "protect", text })}>Bỏ khóa</Button>
        </div>
      ))}
    </div>
  );
}
