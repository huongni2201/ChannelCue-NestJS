// Diff và dữ liệu cho màn So sánh. Thuần (test bằng node).
import type { ModelCallDetail, PlaygroundDraft, PlaygroundResult, PromptSegment, PromptVersion, TraceDetail } from "@shared/ai-inspector";
import { UNKNOWN, usageLabel } from "./format.ts";
import { bySequence, includedText, includedTokens } from "./prompt.ts";

export type DiffType = "same" | "add" | "del" | "change";
export interface DiffRow { type: DiffType; a: string | null; b: string | null }

// shortcut: LCS bậc hai, quá ngưỡng này thì coi cả phần giữa là đã đổi; dùng Myers nếu cần diff payload hàng nghìn dòng.
const MAX_CELLS = 4_000_000;

export function diffLines(a: string, b: string): DiffRow[] {
  const left = a ? a.split(/\r?\n/) : [];
  const right = b ? b.split(/\r?\n/) : [];
  let head = 0;
  while (head < left.length && head < right.length && left[head] === right[head]) head++;
  let tail = 0;
  while (tail < left.length - head && tail < right.length - head && left[left.length - 1 - tail] === right[right.length - 1 - tail]) tail++;
  const x = left.slice(head, left.length - tail);
  const y = right.slice(head, right.length - tail);
  const same = (line: string): DiffRow => ({ type: "same", a: line, b: line });
  const rows = left.slice(0, head).map(same);
  let dels: string[] = [];
  let adds: string[] = [];
  // Một chùm bớt đi liền một chùm thêm vào được ghép cặp thành "đổi".
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++)
      rows.push({ type: i >= dels.length ? "add" : i >= adds.length ? "del" : "change", a: dels[i] ?? null, b: adds[i] ?? null });
    dels = [];
    adds = [];
  };
  if (x.length * y.length > MAX_CELLS) { dels = x; adds = y; }
  else {
    const width = y.length + 1;
    const lcs = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
      lcs[i * width + j] = x[i] === y[j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { flush(); rows.push(same(x[i])); i++; j++; }
      else if (j >= y.length || (i < x.length && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) dels.push(x[i++]);
      else adds.push(y[j++]);
    }
  }
  flush();
  return rows.concat(left.slice(left.length - tail).map(same));
}

export interface SegmentDiff { key: string; type: DiffType; a: PromptSegment | null; b: PromptSegment | null }

function keyed(segments: PromptSegment[]) {
  const seen = new Map<string, number>();
  return new Map([...segments].sort(bySequence).map((s) => {
    const base = [s.category, s.sourceType, s.sourceReference, s.role].join("|");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return [`${base}|${n}`, s];
  }));
}

/** Ghép đoạn theo loại + nguồn + role + lần xuất hiện; không ghép theo id vì id khác nhau giữa hai lượt. */
export function diffSegments(a: PromptSegment[], b: PromptSegment[]): SegmentDiff[] {
  const left = keyed(a);
  const right = keyed(b);
  return [...new Set([...left.keys(), ...right.keys()])].map((key) => {
    const x = left.get(key) ?? null;
    const y = right.get(key) ?? null;
    const type: DiffType = !x ? "add" : !y ? "del"
      : x.content !== y.content || x.included !== y.included || x.finalLength !== y.finalLength ? "change" : "same";
    return { key, type, a: x, b: y };
  });
}

/** JSON xếp khoá để khác thứ tự khoá không thành khác biệt; thứ tự mảng (message) giữ nguyên. */
export const stableJson = (value: unknown) => value === null || value === undefined ? "" : JSON.stringify(value, (_, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v, 2);

export const delta = (a: number | null, b: number | null) => a == null || b == null ? null : b - a;
export const fmtDelta = (value: number | null, format: (n: number) => string) =>
  value == null ? UNKNOWN : `${value > 0 ? "+" : value < 0 ? "−" : ""}${format(Math.abs(value))}`;

export interface Snapshot {
  label: string;
  text: string;
  segments: PromptSegment[];
  request: unknown;
  response: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCost: number | null;
  durationMs: number | null;
  /** Điều kiện của bên này; chỉ những khoá có dữ liệu. */
  conditions: Record<string, string>;
}

const noNumbers = { response: null, inputTokens: null, outputTokens: null, estimatedCost: null, durationMs: null };

export function textSnapshot(label: string, text: string, source = "Văn bản dán vào"): Snapshot {
  return { label, text, segments: [], request: null, ...noNumbers, conditions: { "Nguồn": source } };
}

export const versionSnapshot = (v: Pick<PromptVersion, "scope" | "version" | "content" | "status">) =>
  textSnapshot(`${v.scope} v${v.version}${v.status === "draft" ? " (nháp)" : ""}`, v.content, "Phiên bản prompt");

function segmentConditions(segments: PromptSegment[]): Record<string, string> {
  if (!segments.length) return {};
  const sent = segments.filter((s) => s.included);
  const count = (category: PromptSegment["category"]) => String(sent.filter((s) => s.category === category).length);
  return {
    "Thành phần ngữ cảnh": [...new Set(sent.map((s) => s.category))].sort().join(", "),
    "Số đoạn tài liệu (RAG)": count("rag"),
    "Số đoạn lịch sử": count("history"),
    "Số đoạn bộ nhớ": count("memory"),
  };
}

export function resultSnapshot(label: string, result: PlaygroundResult, draft: PlaygroundDraft): Snapshot {
  const tokens = result.inputTokens ?? includedTokens(result.segments).total;
  return {
    label, text: includedText(result.segments), segments: result.segments, request: result.request, response: result.response,
    inputTokens: tokens, outputTokens: result.outputTokens, estimatedCost: result.estimatedCost, durationMs: result.durationMs,
    conditions: {
      "Nguồn": "Playground", "Chế độ": result.mode, "Scope": draft.scope, "Model": draft.model, "Tin nhắn thử": draft.message,
      "Max tokens": String(draft.maxTokens), "Temperature": draft.temperature === null ? "không hỗ trợ" : String(draft.temperature),
      "Nguồn số liệu token": usageLabel(result.usageSource), ...segmentConditions(result.segments),
    },
  };
}

export function traceSnapshot(trace: TraceDetail, call: Pick<ModelCallDetail, "request" | "parameters" | "segments"> | null): Snapshot {
  const segments = call?.segments ?? [];
  return {
    label: `Trace ${trace.id}`, text: includedText(segments), segments, request: call?.request ?? null,
    response: trace.postProcessed, inputTokens: trace.inputTokens, outputTokens: trace.outputTokens, estimatedCost: trace.estimatedCost, durationMs: trace.durationMs,
    conditions: {
      "Nguồn": "Trace", "Bot": trace.botId, "Model": trace.model ?? UNKNOWN, "Nhà cung cấp": trace.provider ?? UNKNOWN,
      "Kết cục": trace.outcome, "Mức thu thập": trace.captureLevel, "Số lần gọi model": String(trace.callCount),
      "Nguồn số liệu token": usageLabel(trace.usageSource), "Tham số": stableJson(call?.parameters ?? null) || UNKNOWN, ...segmentConditions(segments),
    },
  };
}

/** Khoá nào một bên không có thì hiện Unknown, không coi là giống. */
export function differentConditions(a: Snapshot, b: Snapshot) {
  return [...new Set([...Object.keys(a.conditions), ...Object.keys(b.conditions)])]
    .map((key) => ({ key, a: a.conditions[key] ?? UNKNOWN, b: b.conditions[key] ?? UNKNOWN }))
    .filter((row) => row.a !== row.b);
}
