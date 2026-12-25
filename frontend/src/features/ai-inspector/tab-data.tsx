// Tab Dữ liệu ngoài và Bộ nhớ: tất cả đã có trong TraceDetail.
import type { ExternalDataRecord, HistoryRecord, MemoryRecord } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { EXTERNAL_LABELS, fmtMs, fmtNumber, fmtTime } from "./format";
import { JsonView } from "./json-view";
import { Code, Empty, Facts, Section } from "./parts";

const MODE = { live: "Gọi trực tiếp", cache: "Từ bộ đệm", synced: "Bản đã đồng bộ" };
const ROLE: Record<HistoryRecord["role"], string> = { customer: "Khách", bot: "Bot", staff: "Nhân viên", system: "Hệ thống" };

export function ExternalTab({ records }: { records: ExternalDataRecord[] }) {
  if (!records.length) return <Empty>Lượt này không đọc dữ liệu ngoài (Kho, Sheets, CRM…).</Empty>;
  return (
    <div className="flex flex-col gap-3">
      {records.map((r, i) => (
        <article key={i} className="rounded-lg border px-3 py-2.5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <b className="text-[13px]">{r.source} · {r.operation}</b>
            <Badge variant={r.status === "ok" ? "ok" : r.status === "empty" ? "default" : "error"}>{EXTERNAL_LABELS[r.status]}</Badge>
          </div>
          <Facts rows={[
            ["Lúc", fmtTime(r.at)], ["Kiểu đọc", MODE[r.mode]], ["Đồng bộ lần cuối", fmtTime(r.lastSyncedAt)], ["Số bản ghi", fmtNumber(r.recordCount)],
            ["Thời gian", fmtMs(r.durationMs)], ["Token", fmtNumber(r.tokenCount)], ["Trường dùng", r.fields.join(", ")],
          ]} />
          {r.error && <Code className="mt-2 border-destructive-border bg-destructive-soft text-destructive">{r.error}</Code>}
          {r.includedText !== null && <><p className="mb-1 mt-2 text-[12px] font-semibold">Phần đưa vào prompt</p><Code className="max-h-48">{r.includedText || "(rỗng)"}</Code></>}
          {r.records !== null && (
            <details className="mt-2"><summary className="cursor-pointer text-[13px] text-muted-foreground">Bản ghi đọc được ({r.records.length})</summary>
              <div className="mt-2"><JsonView value={r.records} label={`Bản ghi ${r.source}`} /></div>
            </details>
          )}
        </article>
      ))}
    </div>
  );
}

const Pairs = ({ data }: { data: Record<string, string> | null }) =>
  data && Object.keys(data).length ? <Facts rows={Object.entries(data)} /> : <p className="text-[13px] text-muted-foreground">Không có.</p>;

export function MemoryTab({ memory }: { memory: MemoryRecord | null }) {
  if (!memory) return <Empty>Lượt này không dùng lịch sử hội thoại hay bộ nhớ.</Empty>;
  return (
    <>
      <Section title="Giới hạn">
        <Facts rows={[["Tin trước khi cắt", memory.messagesBefore], ["Tin được gửi", memory.messagesAfter], ["Giới hạn đang áp dụng", memory.budget]]} />
      </Section>
      <Section title="Tóm tắt">{memory.summary ? <Code>{memory.summary}</Code> : <p className="text-[13px] text-muted-foreground">Không có.</p>}</Section>
      <Section title="Ghi nhớ về khách"><Pairs data={memory.customerMemory} /></Section>
      <Section title="Hồ sơ khách"><Pairs data={memory.customerProfile} /></Section>
      <Section title={`Lịch sử (${memory.history.length})`}>
        {!memory.history.length && <p className="text-[13px] text-muted-foreground">Không có tin nào.</p>}
        <ol className="flex flex-col gap-1.5">
          {memory.history.map((h, i) => (
            <li key={i} className={h.included ? "rounded-lg border px-3 py-2" : "rounded-lg border border-dashed bg-muted-soft px-3 py-2"}>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <b>{ROLE[h.role]}</b><span className="text-muted-foreground">{fmtTime(h.sentAt)}</span>
                <Badge variant={h.included ? "ok" : "default"}>{h.included ? "Đã gửi" : "Bị loại"}</Badge>
                {h.truncated && <Badge variant="warn">Bị cắt</Badge>}
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{h.text ?? <span className="text-muted-foreground">Không lưu nội dung.</span>}</p>
              {!h.included && h.exclusionReason && <p className="mt-1 text-[12.5px] text-warning">Lý do: {h.exclusionReason}</p>}
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
