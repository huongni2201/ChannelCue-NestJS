// Tab Kiến thức (RAG): tìm được -> bị lọc -> thật sự đưa vào prompt.
import type { RetrievalRecord } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { fmtMs, fmtNumber } from "./format";
import { Code, Empty, Facts, Section } from "./parts";

function Retrieval({ record }: { record: RetrievalRecord }) {
  const included = record.chunks.filter((c) => c.included).length;
  return (
    <>
      <Facts rows={[
        ["Câu gốc", record.originalQuery], ["Câu đem tìm", record.searchQuery], ["Từ khoá viết thêm", record.rewrittenKeywords.join(", ") || "Không"],
        ["Cách tìm", record.method], ["Top K", fmtNumber(record.topK)], ["Thời gian", fmtMs(record.durationMs)],
      ]} />
      {record.error && <Code className="mt-2 border-destructive-border bg-destructive-soft text-destructive">{record.error}</Code>}
      <p className="my-2.5 text-[13px] font-semibold">Tìm thấy {record.chunks.length} · Bị lọc {record.chunks.length - included} · Đưa vào prompt {included}</p>
      {!record.chunks.length && <Empty>Không tìm được đoạn tài liệu nào.</Empty>}
      <ol className="flex flex-col gap-2">
        {record.chunks.map((c, i) => (
          <li key={i} className={c.included ? "rounded-lg border px-3 py-2" : "rounded-lg border border-dashed bg-muted-soft px-3 py-2"}>
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <b>#{c.rank}</b><span className="min-w-0 break-all">{c.source}</span>
              <Badge variant={c.included ? "ok" : "default"}>{c.included ? "Đã đưa vào prompt" : "Bị lọc"}</Badge>
              {c.strong === false && <Badge variant="warn">Đoạn yếu</Badge>}
              {c.truncated && <Badge variant="warn">Bị cắt</Badge>}
              <span className="ml-auto text-[12px] text-muted-foreground">
                {c.score != null && `${c.scoreType ?? "Điểm"} ${fmtNumber(c.score)} · `}{fmtNumber(c.tokenCount)} token
              </span>
            </div>
            {!c.included && c.exclusionReason && <p className="mt-1 text-[12.5px] text-warning">Lý do: {c.exclusionReason}</p>}
            {c.content === null ? <p className="mt-1 text-[12.5px] text-muted-foreground">Không lưu nội dung.</p> : <Code className="mt-1.5 max-h-40">{c.content}</Code>}
          </li>
        ))}
      </ol>
    </>
  );
}

export function KnowledgeTab({ records }: { records: RetrievalRecord[] }) {
  if (!records.length) return <Empty>Lượt này không tìm trong tài liệu.</Empty>;
  return <>{records.map((record, i) => <Section key={i} title={`Lần tìm ${i + 1}`}><Retrieval record={record} /></Section>)}</>;
}
