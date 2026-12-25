// Hiện một PlaygroundResult (preview bây giờ, playground dùng lại sau).
import type { PlaygroundResult, RunMode } from "@shared/ai-inspector";
import { Alert } from "@/shared/ui/alert";
import { DiagnosticList } from "./diagnostic-list";
import { fmtMs, fmtNumber, fmtVnd, usageLabel } from "./format";
import { JsonView } from "./json-view";
import { Code, Facts, Section } from "./parts";
import { SegmentList } from "./segment-list";

const MODE_NOTES: Record<RunMode, string> = {
  preview: "Xem trước — không phải request đã gửi. Không lưu cấu hình và không gọi AI.",
  mock: "Dữ liệu giả lập — chạy thử với phản hồi giả, không gọi AI.",
  live: "Chạy thật: request đã được gửi tới nhà cung cấp. Không gửi tin cho khách.",
};

export function PreviewResult({ result }: { result: PlaygroundResult }) {
  return (
    <div className="min-w-0">
      <Alert variant="info" className="font-semibold">{MODE_NOTES[result.mode]}</Alert>
      {result.notes.length > 0 && <Alert><ul className="list-disc pl-4">{result.notes.map((note, i) => <li key={i}>{note}</li>)}</ul></Alert>}
      {result.response !== null && <Section title={result.mock ? "Phản hồi giả (không phải model trả lời)" : "Phản hồi của model"}><Code>{result.response}</Code></Section>}
      <Section title="Ước lượng">
        <Facts rows={[["Token vào", fmtNumber(result.inputTokens)], ["Token ra", fmtNumber(result.outputTokens)], ["Nguồn số liệu", usageLabel(result.usageSource)], ["Thời gian", fmtMs(result.durationMs)], ["Chi phí", fmtVnd(result.estimatedCost)]]} />
      </Section>
      {result.diagnostics.length > 0 && <Section title="Chẩn đoán"><DiagnosticList items={result.diagnostics} /></Section>}
      <Section title="Các đoạn prompt"><SegmentList segments={result.segments} preview={result.mode !== "live"} /></Section>
      <Section title="Request"><JsonView value={result.request} label="Request xem trước" /></Section>
    </div>
  );
}
