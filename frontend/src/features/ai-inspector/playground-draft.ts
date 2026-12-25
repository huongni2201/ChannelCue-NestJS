// Dựng bản nháp Playground / test case. Thuần (test bằng node).
import type { PlaygroundDraft, PromptScope, TestCase, TestRun, TestStatus } from "@shared/ai-inspector";

export const SOURCES = [
  ["businessProfile", "Hồ sơ doanh nghiệp"], ["history", "Lịch sử chat"], ["passages", "Tài liệu (RAG)"],
  ["memory", "Bộ nhớ khách"], ["toolResults", "Kết quả công cụ giả"],
] as const;
export type SourceKey = typeof SOURCES[number][0];

const EMPTY: Pick<PlaygroundDraft, SourceKey> = { businessProfile: null, history: [], passages: [], memory: {}, toolResults: {} };

/** Bản gửi đi: nguồn bị tắt thành rỗng, bản đang sửa giữ nguyên để bật lại được. */
export const runDraft = (draft: PlaygroundDraft, off: readonly SourceKey[]): PlaygroundDraft =>
  ({ ...draft, ...Object.fromEntries(off.map((key) => [key, EMPTY[key]])) });

/** Mỗi dòng "khoá: giá trị". null = có dòng sai dạng. */
export function parsePairs(text: string): Record<string, string> | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.some((l) => l.indexOf(":") < 1)) return null;
  return Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
}
export const formatPairs = (record: Record<string, string> | null) => Object.entries(record ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n");

/** Chỉ nhận object JSON; null = sai dạng. Để trống = {}. */
export function parseObject(text: string): Record<string, unknown> | null {
  if (!text.trim()) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export const parseList = (text: string) => text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

export const newCase = (input: PlaygroundDraft): Omit<TestCase, "id"> => ({
  name: "", description: "", input, expectedBehavior: "", mockResponse: null, mockToolCalls: [], assertions: [], tags: [],
});

// Hợp đồng chưa có cờ "editable": scope chỉ xem được hiểu là maxLength <= 0.
export const canEditScope = (scope: Pick<PromptScope, "maxLength">) => scope.maxLength > 0;

export interface RunComparison { caseId: string; caseName: string; a: TestStatus | null; b: TestStatus | null; changed: boolean }

export function compareRuns(a: TestRun, b: TestRun): RunComparison[] {
  const left = new Map(a.results.map((r) => [r.caseId, r]));
  const right = new Map(b.results.map((r) => [r.caseId, r]));
  return [...new Set([...left.keys(), ...right.keys()])].map((caseId) => {
    const x = left.get(caseId)?.status ?? null;
    const y = right.get(caseId)?.status ?? null;
    return { caseId, caseName: (left.get(caseId) ?? right.get(caseId))!.caseName, a: x, b: y, changed: x !== y };
  });
}
