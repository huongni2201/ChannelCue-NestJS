// Kết luận chung, các nút quyết định của chủ kênh và số lượt đã dùng.
import { useState } from "react";
import { navigateTo } from "@/dashboard/navigation";
import { ActionButton, ConfirmButton } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { MAX_LIMIT, STEP_LABELS, type ReviewView, type Step } from "@shared/content-review";
import type { Act } from "./api";
import { currentVersion, openFindings, verdict } from "./view";

export function Verdict({ view, act }: { view: ReviewView; act: Act }) {
  const { session, running } = view;
  const { title, detail } = verdict(view);
  const step = session.step;
  const open = session.status === "open" && session.steps[step].status !== "locked";
  const reopenable = (["plan", "content"] as Step[]).filter((s) => session.status !== "cancelled" && session.steps[s].status === "locked");
  return (
    <Card className="grid gap-2.5 border-primary/25">
      <h3 className="m-0 text-sm font-semibold" role="status">{title}</h3>
      <p className="m-0 text-sm text-muted-foreground">{detail}</p>
      {open && !running && <p className="m-0 text-xs text-muted-foreground">Chỉ đạo, phán ý kiến, khóa đoạn và tự sửa làm đổi bản đang quyết định.</p>}
      {running && <p className="m-0 text-xs text-warning">Đang chạy: chỉ đạo, phán ý kiến, khóa đoạn và tự sửa sẽ biến kết quả đang chờ thành bản tham khảo. Ý kiến và câu hỏi thì không.</p>}
      <div className="flex flex-wrap gap-1.5">
        {running && <Button size="sm" variant="destructive" onClick={() => act({ type: "stop" })}>Dừng</Button>}
        {open && !running && (
          <>
            <ActionButton size="sm" onAction={() => act({ type: "run" })}>Chạy vòng góp ý</ActionButton>
            {!!openFindings(view).length && <ActionButton size="sm" onAction={() => act({ type: "revise" })}>Sửa theo ý kiến</ActionButton>}
          </>
        )}
        {open && currentVersion(view) && <ConfirmButton size="sm" variant="default" label={`Chốt ${STEP_LABELS[step].toLowerCase()}`} armedLabel="Bấm lần nữa để chốt" onConfirm={async () => { await act({ type: "lock", step }); }} />}
        {reopenable.map((s) => <Button key={s} size="sm" onClick={() => act({ type: "reopen", step: s })}>Mở lại {STEP_LABELS[s].toLowerCase()}</Button>)}
        {session.postId && <Button size="sm" variant="default" onClick={() => navigateTo("approvals")}>Mở Chờ duyệt</Button>}
        {session.status === "open" && <ConfirmButton size="sm" variant="ghost" label="Hủy phiên" armedLabel="Bấm lần nữa để hủy" onConfirm={async () => { await act({ type: "cancel" }); }} />}
      </div>
      <Usage view={view} act={act} />
    </Card>
  );
}

function Usage({ view, act }: { view: ReviewView; act: Act }) {
  const [limit, setLimit] = useState<number | null>(null);
  const tokens = view.turns.reduce((sum, t) => sum + t.tokens, 0);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
      <span>Đã dùng {view.used}/{view.session.limit} lượt AI{tokens ? ` · ${tokens.toLocaleString("vi-VN")} token` : ""} · hạn mức còn lại: chưa rõ</span>
      {view.session.status !== "cancelled" && (
        <form className="flex items-center gap-1.5" onSubmit={async (e) => { e.preventDefault(); if (limit !== null && await act({ type: "limit", limit })) setLimit(null); }}>
          <Input aria-label="Số lượt AI tối đa" type="number" min={1} max={MAX_LIMIT} className="w-20" value={limit ?? view.session.limit} onChange={(e) => setLimit(Number(e.target.value))} />
          <Button type="submit" size="sm" disabled={limit === null}>Đặt giới hạn</Button>
        </form>
      )}
    </div>
  );
}
