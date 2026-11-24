import { useCallback, useEffect, useState } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import type { LearnedEntry, LearningQueues } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { PageShell } from "@/components/page-shell";

function EntryCard({ entry, approved, onChanged }: { entry: LearnedEntry; approved: boolean; onChanged: () => void }) {
  const [question, setQuestion] = useState(entry.question), [answer, setAnswer] = useState(entry.answer);
  const review = (action: "approve" | "discard") => async () => {
    try {
      await api.learning.review({ id: entry.id, question, answer }, action);
      toast(action === "discard" ? "Đã bỏ" : "Đã lưu — bot dùng ngay");
      onChanged();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <Card className="mt-2">
      <Input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label="Câu hỏi" />
      <Textarea className="mt-2" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Câu trả lời đúng…" aria-label="Câu trả lời" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="default" onClick={review("approve")}>{approved ? "Lưu sửa" : "Duyệt cho bot học"}</Button>
        <Button onClick={review("discard")}>{approved ? "Xoá khỏi bộ nhớ bot" : "Bỏ qua"}</Button>
      </div>
    </Card>
  );
}

const QUEUES: { title: string; key: keyof LearningQueues; approved: boolean }[] = [
  { title: "Chờ duyệt", key: "cho", approved: false },
  { title: "Tài liệu chưa có", key: "thieu", approved: false },
  { title: "Đã học", key: "duyet", approved: true },
];

export function LearningPage() {
  const { reloadStatus } = useApp();
  const [queues, setQueues] = useState<LearningQueues | null>(null);
  const load = useCallback(() => { api.learning.list().then(setQueues).catch(() => {}); }, []);
  useEffect(load, [load]);
  const refresh = () => { load(); reloadStatus(); };

  return (
    <PageShell title="Bot tự học" description={<>Mỗi khi bạn trả lời tay một câu khách hỏi, cặp hỏi–đáp nằm ở đây chờ duyệt. Câu khách hỏi mà tài liệu chưa có cũng được ghi lại — điền câu trả lời rồi duyệt, lần sau bot tự trả lời đúng. Mọi câu đã duyệt gom vào tài liệu <code>hoi-dap-da-hoc.txt</code>.</>}>
      {QUEUES.map(({ title, key, approved }) => {
        const entries = queues?.[key];
        return (
          <div key={key}>
            <h2 className="mt-[18px] flex items-center gap-2 text-base font-semibold">{title} <span className="text-[13px] font-normal text-muted-foreground">{entries ? `(${entries.length})` : ""}</span></h2>
            {entries && !entries.length && <p className="text-[13px] text-muted-foreground">Chưa có.</p>}
            {entries?.map((entry) => <EntryCard key={entry.id + entry.question + entry.answer} entry={entry} approved={approved} onChanged={refresh} />)}
          </div>
        );
      })}
    </PageShell>
  );
}
