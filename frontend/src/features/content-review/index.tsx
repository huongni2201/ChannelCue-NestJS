import { useState } from "react";
import { navigateTo } from "@/dashboard/navigation";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { readIdeas, readSelection, saveSelection, selectionKey, type Selection } from "./api";
import { Connections } from "./connections";
import { OpenForm } from "./open-form";
import { SessionView } from "./session";

export function ContentReviewTab() {
  const [selection, setSelection] = useState(readSelection);
  // Khoá chốt lúc mở trang: phiên mở xong sau khi đổi lĩnh vực vẫn ghi vào lĩnh vực đã bấm.
  const [key] = useState(selectionKey);
  const select = (next: Selection) => { saveSelection(next, key); setSelection(next); };
  if (selection.sessionId) return <SessionView key={selection.sessionId} sessionId={selection.sessionId} onBack={() => select({})} />;
  if (selection.ideaId) return <OpenForm key={selection.ideaId} ideaId={selection.ideaId} onOpened={(sessionId) => select({ sessionId })} onBack={() => select({})} />;
  return <ReviewList onSelect={select} />;
}

function ReviewList({ onSelect }: { onSelect: (next: Selection) => void }) {
  const ideas = useRemote(readIdeas);
  const rows = (ideas.data ?? []).filter((i) => i.reviewSessionId || i.status === "picked").reverse();
  return (
    <div className="grid gap-3.5">
      <p className="m-0 text-sm text-muted-foreground">Ba AI góp ý, bạn chốt từng bước. Bài chỉ được tạo ở Chờ duyệt, không tự đăng.</p>
      {ideas.error && <Alert variant="error">{ideas.error} <Button size="sm" onClick={ideas.reload}>Thử lại</Button></Alert>}
      {ideas.loading && !ideas.data && <p className="m-0 text-sm text-muted-foreground">Đang tải…</p>}
      {ideas.data && !rows.length && (
        <Card className="grid justify-items-center gap-2 text-center text-muted-foreground">
          Chưa có ý nào để đưa vào hội đồng.
          <Button size="sm" variant="default" onClick={() => navigateTo("ideas")}>Sang trang Ý tưởng</Button>
        </Card>
      )}
      {rows.map((idea) => (
        <Card key={idea.id} className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 min-w-0 flex-1 break-words text-sm font-semibold">{idea.title}</h3>
          {idea.reviewSessionId
            ? <Button size="sm" onClick={() => onSelect({ sessionId: idea.reviewSessionId })}>Mở hội đồng</Button>
            : <Button size="sm" variant="default" onClick={() => onSelect({ ideaId: idea.id })}>Đưa vào hội đồng</Button>}
        </Card>
      ))}
      <Connections />
    </div>
  );
}
