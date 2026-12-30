// Khung chat của nhóm: thành viên, tin nhắn từ cũ đến mới, thanh quyết định và ô nhắn của chủ kênh.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Textarea } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { AI_LABELS, ROLE_LABELS, ROLES, STEP_LABELS, type ReviewView } from "@shared/content-review";
import type { Act } from "./api";
import { Avatar, DirectiveMessage, TurnMessage, VersionMessage } from "./message";
import { Verdict } from "./verdict";
import { plainTag, readMentions, stances, timeline } from "./view";
import { shortDate } from "@/shared/lib/time";

/** Còn cách đáy chừng này vẫn coi là đang đọc tin mới nhất. */
const NEAR_BOTTOM_PX = 120;

interface Props { view: ReviewView; act: Act; onQuote: (quote: string, versionId: string | null) => void; onShow: (versionId: string) => void }

export function Thread({ view, act, onQuote, onShow }: Props) {
  const open = view.session.status === "open";
  const items = timeline(view);
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef(0);
  const [atEnd, setAtEnd] = useState(true);
  const measure = () => {
    const box = list.current;
    if (box) setAtEnd(box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM_PX);
  };
  const toEnd = () => list.current?.scrollTo(0, list.current.scrollHeight);
  // Có tin mới thì đưa đầu tin đó vào tầm mắt để đọc xuôi; đang xem tin cũ thì không kéo đi.
  useEffect(() => {
    const box = list.current;
    const first = box?.children[seen.current] as HTMLElement | undefined;
    if (box && first && !seen.current) toEnd();
    else if (box && first && atEnd) box.scrollTo(0, first.offsetTop - box.offsetTop);
    seen.current = items.length;
    measure();
  }, [items.length, view.running]);

  return (
    <Card className="flex flex-col gap-0 p-0">
      <header className="grid gap-2 border-b border-border p-3.5">
        <h3 className="m-0 text-sm font-semibold">Nhóm nội dung</h3>
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0" aria-label="Ý của từng thành viên">
          {stances(view).map(({ role, ai, text, tone }) => (
            <li key={role} className="flex items-center gap-2 text-[13px]">
              <Avatar role={role} />
              <span className="grid justify-items-start gap-0.5"><span><b>{ROLE_LABELS[role]}</b> <span className="text-muted-foreground">{AI_LABELS[ai]}</span></span><Badge variant={tone}>{text}</Badge></span>
            </li>
          ))}
        </ul>
      </header>
      <div className="relative">
        <div ref={list} onScroll={measure} className="grid h-[min(46vh,40rem)] min-h-72 content-start gap-4 overflow-y-auto p-3.5" tabIndex={0} role="region" aria-label="Tin nhắn của nhóm">
          {items.map((item) => {
            if (item.type === "divider") return <Divider key={item.key} label={`${STEP_LABELS[item.step]} · vòng ${item.round}`} at={item.at} />;
            if (item.type === "directive") return <DirectiveMessage key={item.key} directive={item.directive} open={open} act={act} />;
            if (item.type === "version") return <VersionMessage key={item.key} version={item.version} view={view} onShow={onShow} />;
            return <TurnMessage key={item.key} turn={item.turn} view={view} act={act} onQuote={onQuote} />;
          })}
        </div>
        {!atEnd && <Button size="sm" className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-md" onClick={toEnd}>Xuống tin mới nhất</Button>}
      </div>
      <div className="grid gap-3 border-t border-border p-3.5">
        <Verdict view={view} act={act} />
        {view.session.status !== "cancelled" && <Composer view={view} act={act} onSent={toEnd} />}
      </div>
    </Card>
  );
}

const Divider = ({ label, at }: { label: string; at: string }) => (
  <p className="m-0 flex items-center gap-3 text-xs font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-border before:content-[''] after:h-px after:flex-1 after:bg-border after:content-['']">
    {label} · {shortDate(at)}
  </p>
);

/** Gõ `@` để gọi riêng một AI hoặc ra chỉ đạo; không gắn tag là nhắn cả nhóm. */
const MENTION_AT_CARET = /(^|\s)@([\p{L}\p{M}]*)$/u;

function Composer({ view, act, onSent }: { view: ReviewView; act: Act; onSent: () => void }) {
  const { seats } = view.session.steps[view.session.step];
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const { ais, direct, text: clean } = readMentions(text);

  const typed = MENTION_AT_CARET.exec(text.slice(0, caret))?.[2];
  const options = typed === undefined || dismissed ? [] : [
    ...ROLES.map((role) => ({ tag: AI_LABELS[seats[role]].toLowerCase(), label: ROLE_LABELS[role] })),
    { tag: "chỉđạo", label: "Cả nhóm bắt buộc làm theo" },
  ].filter((o) => plainTag(o.tag).startsWith(plainTag(typed)));
  const chosen = options[Math.min(active, options.length - 1)];

  const insert = (tag: string) => {
    const head = text.slice(0, caret).replace(MENTION_AT_CARET, `$1@${tag} `);
    setText(head + text.slice(caret));
    setCaret(head.length);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(head.length, head.length); });
  };
  const send = async () => {
    if (busy || !clean) return;
    setBusy(true);
    const sent = text;
    const [ai, ...also] = ais;
    // Chữ gõ thêm trong lúc chờ gửi thì giữ lại.
    if (await act(direct ? { type: "direct", text: clean } : ai ? { type: "ask", ai, also, text: clean } : { type: "say", text: clean })) {
      setText((now) => (now === sent ? "" : now));
      onSent();
    }
    setBusy(false);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void send(); };
  const onKeyDown = (event: KeyboardEvent) => {
    // Đang gõ dấu bằng bộ gõ thì phím chỉ chốt chữ.
    if (event.nativeEvent.isComposing) return;
    if (chosen) {
      const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (move) { event.preventDefault(); setActive((options.indexOf(chosen) + move + options.length) % options.length); return; }
      if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); insert(chosen.tag); return; }
      if (event.key === "Escape") { event.preventDefault(); setDismissed(true); return; }
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    void send();
  };
  return (
    <form className="grid gap-2" onSubmit={submit}>
      <p className="m-0 text-xs text-muted-foreground">
        {direct ? "Chỉ đạo cả nhóm, không tốn lượt AI."
          : ais.length ? `${ais.map((ai) => AI_LABELS[ai]).join(", ")} trả lời, tốn ${ais.length} lượt AI.`
            : `${ROLE_LABELS.maker} trả lời thay nhóm, tốn 1 lượt AI. Gõ @ để gọi riêng hoặc ra chỉ đạo.`}
      </p>
      {view.running && direct && <p className="m-0 text-xs text-warning">Đang có lượt chạy: ra chỉ đạo bây giờ thì kết quả đó chỉ còn để tham khảo.</p>}
      <div className="relative flex items-end gap-2">
        {chosen && (
          <ul id="mention-list" role="listbox" aria-label="Gắn tag" className="absolute bottom-full left-0 z-10 m-0 mb-1 grid w-72 max-w-full list-none gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            {options.map((o) => (
              <li
                key={o.tag} id={`mention-${o.tag}`} role="option" aria-selected={o === chosen}
                className={cn("flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 text-sm", o === chosen && "bg-muted")}
                onMouseDown={(e) => { e.preventDefault(); insert(o.tag); }}
              >
                <b>@{o.tag}</b><span className="text-xs text-muted-foreground">{o.label}</span>
              </li>
            ))}
          </ul>
        )}
        <Textarea
          ref={box} aria-label="Tin nhắn của bạn" aria-controls={chosen ? "mention-list" : undefined} aria-activedescendant={chosen ? `mention-${chosen.tag}` : undefined}
          className="min-h-10 flex-1 rounded-2xl" rows={1} maxLength={2000} placeholder="Nhắn cả nhóm… (@ để gọi riêng)" value={text}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setActive(0); setDismissed(false); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={onKeyDown}
        />
        <Button type="submit" variant="default" size="icon" className="size-10 rounded-full" aria-label="Gửi" title="Gửi (Enter). Xuống dòng: Shift + Enter" disabled={busy || !clean}><Icon name="send" className="size-4" /></Button>
      </div>
    </form>
  );
}
