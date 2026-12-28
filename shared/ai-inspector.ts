// Hợp đồng HTTP của AI Prompt Inspector, dùng chung backend và frontend.
// Chỉ có kiểu và hằng thuần: không React, không Node. Lỗi trả về dạng { error: string }.

export type CaptureLevel = 'off' | 'metadata' | 'redacted';
export type TraceStatus = 'running' | 'completed' | 'failed' | 'interrupted';
/** Lượt kết thúc ra sao. `ai` = câu do model sinh; các giá trị khác không gọi model hoặc model không quyết định. */
export type TraceOutcome = 'ai' | 'cache' | 'quick_answer' | 'hold' | 'fallback_reply' | 'silent' | 'error' | 'none';
/** provider = số do nhà cung cấp báo (Actual); estimated = tự ước lượng; unknown = không có dữ liệu (không được hiện 0). */
export type UsageSource = 'provider' | 'estimated' | 'unknown';

/**
 * Điểm cuối cùng ứng dụng quan sát được. Phần máy chủ/nhà cung cấp tự ghép thêm (prompt hệ thống
 * của RevidAPI, agy, ChatGPT/Gemini web) nằm sau điểm này và KHÔNG nhìn thấy được.
 */
export type CaptureBoundary =
  | 'revidapi-kenh-chat-body'
  | 'openai-chat-body'
  | 'agy-stdin'
  | 'codex-stdin'
  | 'claude-stdin'
  | 'webchat-composer'
  | 'gemini-api-body'
  | 'media-prompt';

const SEGMENT_CATEGORIES = [
  'system', 'developer', 'default_instruction', 'custom_instruction', 'persona', 'business_rule', 'rag',
  'external_data', 'customer_profile', 'memory', 'history', 'tool_definition', 'tool_result',
  'user_message', 'output_contract', 'fallback_instruction', 'unknown',
] as const;
export type SegmentCategory = typeof SEGMENT_CATEGORIES[number];

export interface PromptSegment {
  id: string;
  callId: string | null;
  sequence: number;
  role: string | null;
  category: SegmentCategory;
  /** Mã nguồn logic ổn định, ví dụ 'chat-hub.config.persona'. */
  sourceType: string;
  /** Chi tiết nguồn: tên tài liệu, tên hàm, mã thiết lập. */
  sourceReference: string | null;
  promptVersionId: string | null;
  /** null khi mức thu thập là metadata. */
  content: string | null;
  tokenCount: number | null;
  tokenCountSource: UsageSource;
  included: boolean;
  exclusionReason: string | null;
  truncated: boolean;
  originalLength: number;
  finalLength: number;
  metadata: Record<string, unknown>;
}

export interface ModelCallSummary {
  id: string;
  traceId: string;
  parentCallId: string | null;
  sequence: number;
  attemptNumber: number;
  purpose: string;
  provider: string;
  model: string;
  status: 'ok' | 'error';
  error: string | null;
  startedAt: number;
  completedAt: number | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  totalTokens: number | null;
  usageSource: UsageSource;
  captureBoundary: CaptureBoundary;
  /** VND theo đơn giá người dùng đặt; null khi không có đơn giá. */
  estimatedCost: number | null;
}

export interface ModelCallResponse {
  raw: unknown;
  parsed: string | null;
  finishReason: string | null;
  model: string | null;
}

export interface ModelCallDetail extends ModelCallSummary {
  parameters: Record<string, unknown>;
  /** Payload đã làm sạch; null khi mức thu thập là metadata. */
  request: unknown;
  response: ModelCallResponse | null;
  segments: PromptSegment[];
}

export interface RetrievalChunk {
  source: string;
  chunkId: string | null;
  content: string | null;
  score: number | null;
  scoreType: string | null;
  rank: number;
  /** false = đoạn yếu (không đủ để tự gửi). */
  strong: boolean | null;
  included: boolean;
  exclusionReason: string | null;
  tokenCount: number | null;
  truncated: boolean;
}

export interface RetrievalRecord {
  originalQuery: string | null;
  searchQuery: string | null;
  rewrittenKeywords: string[];
  method: string;
  topK: number | null;
  durationMs: number | null;
  error: string | null;
  chunks: RetrievalChunk[];
}

export type ExternalStatus = 'ok' | 'empty' | 'not_connected' | 'forbidden' | 'timeout' | 'error';

export interface ExternalDataRecord {
  source: string;
  operation: string;
  at: number;
  mode: 'live' | 'cache' | 'synced';
  lastSyncedAt: number | null;
  recordCount: number | null;
  records: unknown[] | null;
  fields: string[];
  includedText: string | null;
  durationMs: number | null;
  status: ExternalStatus;
  error: string | null;
  tokenCount: number | null;
}

export interface HistoryRecord {
  role: 'customer' | 'bot' | 'staff' | 'system';
  text: string | null;
  sentAt: number | null;
  included: boolean;
  exclusionReason: string | null;
  truncated: boolean;
}

export interface MemoryRecord {
  summary: string | null;
  customerMemory: Record<string, string> | null;
  customerProfile: Record<string, string> | null;
  messagesBefore: number;
  messagesAfter: number;
  /** Mô tả giới hạn thật đang áp dụng, ví dụ '6 tin, 500 ký tự mỗi tin'. */
  budget: string | null;
  history: HistoryRecord[];
}

export interface ToolRecord {
  id: string;
  name: string;
  description: string | null;
  arguments: unknown;
  parentCallId: string | null;
  nextCallId: string | null;
  requested: boolean;
  accepted: boolean;
  executed: boolean;
  status: 'rejected' | 'ok' | 'queued' | 'failed';
  validation: string | null;
  durationMs: number | null;
  result: unknown;
  error: string | null;
  retryCount: number;
}

export interface TimelineSpan {
  id: string;
  name: string;
  label: string;
  /** Lệch so với lúc bắt đầu trace; các bước song song chồng nhau, không cộng dồn. */
  startMs: number;
  durationMs: number;
  status: 'ok' | 'error';
}

export interface Diagnostic {
  id: string;
  ruleId: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  description: string;
  evidence: string;
  relatedSegmentIds: string[];
  callId: string | null;
  suggestion: string;
  confidence: 'high' | 'medium' | 'low';
  /** Tab trong drawer hoặc đường dẫn trang cấu hình liên quan. */
  target: { tab?: InspectorTab; path?: string } | null;
}

export type InspectorTab =
  | 'overview' | 'prompt' | 'messages' | 'knowledge' | 'external' | 'memory' | 'tools'
  | 'diagnostics' | 'request' | 'response' | 'tokens';

export interface TraceSummary {
  id: string;
  correlationId: string;
  /** 'chat-hub', 'social-agent', 'video-studio'… (ChannelCue chỉ có một bot mỗi loại). */
  botId: string;
  source: string;
  executionType: string;
  outcome: TraceOutcome;
  status: TraceStatus;
  channel: string | null;
  conversationId: string | null;
  incomingMessageId: number | null;
  outgoingMessageId: number | null;
  startedAt: number;
  completedAt: number | null;
  durationMs: number | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  totalTokens: number | null;
  usageSource: UsageSource;
  estimatedCost: number | null;
  currency: 'VND' | null;
  callCount: number;
  retryCount: number;
  toolCount: number;
  warningCount: number;
  errorCount: number;
  promptVersion: { id: string; scope: string; version: number } | null;
  captureLevel: CaptureLevel;
  errorSummary: string | null;
  expiresAt: number;
  redacted: boolean;
  truncated: boolean;
}

export interface TraceDetail extends TraceSummary {
  calls: ModelCallSummary[];
  timeline: TimelineSpan[];
  retrieval: RetrievalRecord[];
  external: ExternalDataRecord[];
  memory: MemoryRecord | null;
  tools: ToolRecord[];
  diagnostics: Diagnostic[];
  /** Câu trả lời sau xử lý của ứng dụng (khác phản hồi thô của model). */
  postProcessed: string | null;
  /** Tin thật sự ghi vào hội thoại. */
  finalMessage: string | null;
  notes: string[];
}

export interface TraceFilter {
  botId?: string;
  conversationId?: string;
  provider?: string;
  model?: string;
  status?: TraceStatus;
  from?: number;
  to?: number;
  hasWarnings?: boolean;
  hasRetry?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

/** Tính trên toàn phạm vi lọc, không chỉ trang đang hiện. */
export interface TraceStats {
  traces: number;
  calls: number;
  totalTokens: number | null;
  estimatedCost: number | null;
  currency: 'VND' | null;
  averageLatencyMs: number | null;
  /** null khi chưa đủ 20 mẫu. */
  p95LatencyMs: number | null;
  errorRate: number | null;
  retryRate: number | null;
  tracesWithWarnings: number;
  tokensByCategory: { category: SegmentCategory; tokens: number }[];
  storageBytes: number;
}

export interface InspectorSettings {
  captureLevel: CaptureLevel;
  retentionDays: number;
  maxPayloadKB: number;
  maxTraceKB: number;
  maxTotalMB: number;
  cleanupMinutes: number;
  /** 0..1 */
  sampleRate: number;
  /** Cho phép chạy AI thật trong Playground/test. Mặc định false. */
  liveTestEnabled: boolean;
  /** Ngưỡng token đầu vào mỗi lần gọi cho chẩn đoán; 0 = không đặt. */
  tokenBudget: number;
  /** Dữ liệu ngoài cache/đồng bộ cũ hơn số phút này thì cảnh báo PROMPT_018; bỏ trống hoặc 0 = không kiểm. */
  externalStaleMinutes?: number;
}

export const DEFAULT_INSPECTOR_SETTINGS: InspectorSettings = {
  captureLevel: 'metadata', retentionDays: 7, maxPayloadKB: 64, maxTraceKB: 512, maxTotalMB: 100,
  cleanupMinutes: 60, sampleRate: 1, liveTestEnabled: false, tokenBudget: 0,
};

// ---------- Phiên bản prompt ----------

export interface PromptScope {
  id: string;
  label: string;
  botId: string;
  description: string;
  /** Nội dung đang chạy thật. */
  liveContent: string;
  liveFingerprint: string;
  currentVersionId: string | null;
  previewable: boolean;
  maxLength: number;
}

export interface PromptVersion {
  id: string;
  scope: string;
  version: number;
  content: string;
  changeSummary: string;
  status: 'draft' | 'published';
  parentVersionId: string | null;
  createdAt: number;
  createdBy: string;
  publishedAt: number | null;
  fingerprint: string;
}

// ---------- Preview / Playground ----------

export interface PlaygroundDraft {
  /** id của PromptScope, ví dụ 'chat-hub.persona'. */
  scope: string;
  message: string;
  persona: string;
  businessProfile: Record<string, string> | null;
  history: { role: 'user' | 'assistant'; content: string }[];
  historyLimit: number;
  passages: { source: string; text: string; enabled: boolean }[];
  memory: Record<string, string>;
  senderName: string;
  channel: string;
  model: string;
  maxTokens: number;
  /** null = model/đường gọi không hỗ trợ. */
  temperature: number | null;
  /** Kết quả giả cho công cụ (không bao giờ chạy công cụ thật). */
  toolResults: Record<string, unknown>;
}

export type RunMode = 'preview' | 'mock' | 'live';

export interface PlaygroundResult {
  mode: RunMode;
  request: unknown;
  segments: PromptSegment[];
  response: string | null;
  /** true: phản hồi là dữ liệu giả, không phải model trả lời. */
  mock: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  usageSource: UsageSource;
  durationMs: number | null;
  estimatedCost: number | null;
  diagnostics: Diagnostic[];
  /** Những gì preview không có: dữ liệu runtime, prompt phía máy chủ… */
  notes: string[];
}

// ---------- Regression ----------

export const ASSERTION_TYPES = [
  'contains', 'not_contains', 'exact', 'json_valid', 'required_field', 'forbidden_field', 'expected_tool', 'no_tool',
  'forbidden_tool', 'max_tokens', 'segment_included', 'segment_excluded', 'no_unresolved_variables', 'no_duplicate_message',
] as const;
export type AssertionType = typeof ASSERTION_TYPES[number];

export interface Assertion {
  type: AssertionType;
  /** prompt = kiểm cách lắp prompt (tất định); response = kiểm phản hồi (mock hoặc live). */
  target: 'prompt' | 'response';
  value: string;
}

export interface TestCase {
  id: string;
  name: string;
  description: string;
  input: PlaygroundDraft;
  expectedBehavior: string;
  /** Phản hồi giả có nhãn; null = không chạy được phần response ở chế độ mock. */
  mockResponse: string | null;
  mockToolCalls: string[];
  assertions: Assertion[];
  tags: string[];
}

export type TestStatus = 'PASS' | 'FAIL' | 'SKIPPED' | 'BLOCKED';

export interface TestCheck {
  assertion: Assertion;
  status: TestStatus;
  expected: string;
  actual: string;
  evidence: string;
}

export interface TestResult {
  caseId: string;
  caseName: string;
  status: TestStatus;
  durationMs: number;
  checks: TestCheck[];
}

export interface TestRun {
  id: string;
  at: number;
  scope: string;
  versionId: string | null;
  versionLabel: string;
  mode: RunMode;
  results: TestResult[];
  summary: Record<TestStatus, number>;
}

export interface Suggestion {
  id: string;
  title: string;
  evidence: string;
  relatedSegmentIds: string[];
  currentTokens: number | null;
  savingTokens: number | null;
  impact: string;
  testRecommendation: string;
}

/** Việc cụ thể của một lời gọi AI bên Social; trace ghi `source` = `social.<việc>`. */
export type SocialTask =
  | "agent" | "post" | "post-scheduled" | "post-adapt" | "post-image" | "ideas" | "reply-suggest" | "chat-test" | "comment"
  | "competitor-remake" | "market-research" | "video-script" | "video-trend" | "remarketing" | "outreach" | "lead-scan" | "lead-reply";
