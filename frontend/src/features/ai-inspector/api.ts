// HTTP của AI Inspector. Hợp đồng kiểu ở shared/ai-inspector.ts; lỗi trả về { error }.
import type {
  CaptureBoundary, CaptureLevel, InspectorSettings, ModelCallResponse, Page, PlaygroundDraft, PlaygroundResult,
  PromptScope, PromptSegment, PromptVersion, RunMode, Suggestion, TestCase, TestRun, TraceDetail, TraceFilter, TraceStats, TraceSummary,
} from "@shared/ai-inspector";
import { createHttp } from "@/shared/lib/http";
import { traceQuery } from "./query";

const BASE = "/api/ai-inspector";
const http = createHttp({ errorField: "error" });
const id = encodeURIComponent;

export interface SettingsInfo { settings: InspectorSettings; storageBytes: number; traceCount: number }
export interface Facets { bots: string[]; providers: string[]; models: string[] }
export interface MessageTraces { items: TraceSummary[]; captureLevel: CaptureLevel }
export interface CallRequest { request: unknown; parameters: Record<string, unknown>; captureBoundary: CaptureBoundary }
export interface CallResponse { response: ModelCallResponse | null; postProcessed: string | null; finalMessage: string | null }

export interface PlaygroundSource { draft: PlaygroundDraft; notes: string[] }
export interface PlaygroundRun { draft: PlaygroundDraft; mode: RunMode; mockResponse?: string; confirmLive?: boolean }
export interface TestRunRequest { scope: string; caseIds?: string[]; versionId?: string; mode: RunMode; confirmLive?: boolean }
export interface VersionInput { content: string; changeSummary: string }

export const inspectorApi = {
  settings: (signal?: AbortSignal) => http.get<SettingsInfo>(`${BASE}/settings`, signal),
  saveSettings: (settings: InspectorSettings) => http.json<SettingsInfo>("PUT", `${BASE}/settings`, settings),
  traces: (filter: TraceFilter, signal?: AbortSignal) => http.get<Page<TraceSummary>>(`${BASE}/traces?${traceQuery(filter)}`, signal),
  stats: (filter: TraceFilter, signal?: AbortSignal) => http.get<TraceStats>(`${BASE}/stats?${traceQuery(filter)}`, signal),
  facets: (signal?: AbortSignal) => http.get<Facets>(`${BASE}/facets`, signal),
  messageTraces: (messageId: number, conversationId: string, signal?: AbortSignal) =>
    http.get<MessageTraces>(`${BASE}/messages/${messageId}/traces?conversationId=${id(conversationId)}`, signal),
  trace: (traceId: string, signal?: AbortSignal) => http.get<TraceDetail>(`${BASE}/traces/${id(traceId)}`, signal),
  segments: (callId: string, signal?: AbortSignal) => http.get<{ items: PromptSegment[] }>(`${BASE}/calls/${id(callId)}/segments`, signal),
  request: (callId: string, signal?: AbortSignal) => http.get<CallRequest>(`${BASE}/calls/${id(callId)}/request`, signal),
  response: (callId: string, signal?: AbortSignal) => http.get<CallResponse>(`${BASE}/calls/${id(callId)}/response`, signal),
  exportUrl: (traceId: string) => `${BASE}/traces/${id(traceId)}/export`,
  deleteTrace: (traceId: string) => http.json<{ ok: true }>("DELETE", `${BASE}/traces/${id(traceId)}`),
  deleteBefore: (before: number) => http.json<{ deleted: number }>("DELETE", `${BASE}/traces?before=${before}&confirm=1`),
  preview: (scope: string, draft: Partial<PlaygroundDraft>) => http.json<PlaygroundResult>("POST", `${BASE}/preview`, { scope, draft }),

  suggestions: (traceId: string, signal?: AbortSignal) => http.get<{ items: Suggestion[] }>(`${BASE}/traces/${id(traceId)}/suggestions`, signal),
  playgroundDraft: (from: { traceId?: string; scope?: string }, signal?: AbortSignal) =>
    http.get<PlaygroundSource>(`${BASE}/playground/draft?${new URLSearchParams(from.traceId ? { traceId: from.traceId } : { scope: from.scope ?? "" })}`, signal),
  playgroundRun: (run: PlaygroundRun) => http.json<PlaygroundResult>("POST", `${BASE}/playground/run`, run),

  scopes: (signal?: AbortSignal) => http.get<{ items: PromptScope[] }>(`${BASE}/scopes`, signal),
  versions: (scope: string, signal?: AbortSignal) => http.get<{ items: PromptVersion[] }>(`${BASE}/scopes/${id(scope)}/versions`, signal),
  createVersion: (scope: string, body: VersionInput & { parentVersionId?: string }) => http.json<PromptVersion>("POST", `${BASE}/scopes/${id(scope)}/versions`, body),
  updateVersion: (versionId: string, body: VersionInput & { expectedFingerprint: string }) => http.json<PromptVersion>("PUT", `${BASE}/versions/${id(versionId)}`, body),
  publishVersion: (versionId: string, expectedLiveFingerprint: string) => http.json("POST", `${BASE}/versions/${id(versionId)}/publish`, { expectedLiveFingerprint }),
  restoreVersion: (versionId: string, expectedLiveFingerprint: string) => http.json("POST", `${BASE}/versions/${id(versionId)}/restore`, { expectedLiveFingerprint }),

  tests: (signal?: AbortSignal) => http.get<{ items: TestCase[] }>(`${BASE}/tests`, signal),
  createTest: (test: Omit<TestCase, "id">) => http.json<TestCase>("POST", `${BASE}/tests`, test),
  updateTest: (test: TestCase) => http.json<TestCase>("PUT", `${BASE}/tests/${id(test.id)}`, test),
  deleteTest: (testId: string) => http.json("DELETE", `${BASE}/tests/${id(testId)}`),
  seedTests: () => http.json<{ added: number }>("POST", `${BASE}/tests/seed`),
  runTests: (body: TestRunRequest) => http.json<TestRun>("POST", `${BASE}/tests/run`, body),
  testRuns: (signal?: AbortSignal) => http.get<{ items: TestRun[] }>(`${BASE}/tests/runs`, signal),
};
