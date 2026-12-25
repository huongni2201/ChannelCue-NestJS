// Đọc các bảng AI Inspector ra đúng kiểu trong shared/ai-inspector.ts. Danh sách không bao giờ kéo cột nội dung lớn.
import type {
  Diagnostic, ModelCallDetail, ModelCallSummary, Page, PromptSegment, TraceDetail, TraceFilter, TraceStats, TraceSummary,
} from '../../../shared/ai-inspector.js';
import { query } from '../../infrastructure/db.js';
import { storageStats } from '../../infrastructure/ai-trace/index.js';

type Row = Record<string, any>;
const P95_MIN_SAMPLES = 20;

const SUMMARY = `t.id, t.correlation_id, t.bot_id, t.source, t.execution_type, t.outcome, t.status, t.channel, t.conversation_id,
  t.incoming_message_id, t.outgoing_message_id, t.started_at, t.completed_at, t.duration_ms, t.provider, t.model, t.input_tokens,
  t.output_tokens, t.cached_tokens, t.total_tokens, t.usage_source, t.estimated_cost, t.call_count, t.retry_count, t.tool_count,
  t.warning_count, t.error_count, t.capture_level, t.error_summary, t.expires_at, t.redacted, t.truncated,
  v.id AS version_id, v.scope AS version_scope, v.version AS version_number`;
const FROM = 'FROM ai_traces t LEFT JOIN ai_prompt_versions v ON v.id = t.prompt_version_id';

const parsed = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== 'string') return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
};

function toSummary(r: Row): TraceSummary {
  return {
    id: r.id, correlationId: r.correlation_id, botId: r.bot_id, source: r.source, executionType: r.execution_type,
    outcome: r.outcome, status: r.status, channel: r.channel, conversationId: r.conversation_id,
    incomingMessageId: r.incoming_message_id, outgoingMessageId: r.outgoing_message_id, startedAt: r.started_at,
    completedAt: r.completed_at, durationMs: r.duration_ms, provider: r.provider, model: r.model, inputTokens: r.input_tokens,
    outputTokens: r.output_tokens, cachedTokens: r.cached_tokens, totalTokens: r.total_tokens, usageSource: r.usage_source,
    estimatedCost: r.estimated_cost, currency: r.estimated_cost === null ? null : 'VND', callCount: r.call_count,
    retryCount: r.retry_count, toolCount: r.tool_count, warningCount: r.warning_count, errorCount: r.error_count,
    promptVersion: r.version_id ? { id: r.version_id, scope: r.version_scope, version: r.version_number } : null,
    captureLevel: r.capture_level, errorSummary: r.error_summary, expiresAt: r.expires_at,
    redacted: !!r.redacted, truncated: !!r.truncated,
  };
}

/** Điều kiện lọc dùng chung cho danh sách và thống kê. */
function where(filter: TraceFilter) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const equal = [['t.bot_id', filter.botId], ['t.conversation_id', filter.conversationId], ['t.status', filter.status]] as const;
  for (const [column, value] of equal) if (value !== undefined) conditions.push(`${column} = ${bind(value)}`);
  // Một trace có thể gọi nhiều model (dự phòng): lọc theo mọi lần gọi.
  const calls = [['provider', filter.provider], ['model', filter.model]] as const;
  for (const [column, value] of calls) {
    if (value !== undefined) conditions.push(`EXISTS (SELECT 1 FROM ai_model_calls c WHERE c.trace_id = t.id AND c.${column} = ${bind(value)})`);
  }
  if (filter.from !== undefined) conditions.push(`t.started_at >= ${bind(filter.from)}`);
  if (filter.to !== undefined) conditions.push(`t.started_at <= ${bind(filter.to)}`);
  if (filter.hasWarnings !== undefined) conditions.push(`(t.warning_count + t.error_count) ${filter.hasWarnings ? '>' : '='} 0`);
  if (filter.hasRetry !== undefined) conditions.push(`t.retry_count ${filter.hasRetry ? '>' : '='} 0`);
  if (filter.search) {
    const pattern = bind(`%${filter.search.replace(/[\\%_]/g, '\\$&')}%`);
    const text = ['t.id', 't.conversation_id', 't.final_message', 't.error_summary', 't.provider', 't.model', 't.execution_type']
      .map((c) => `coalesce(${c}, '')`).join(" || ' ' || ");
    conditions.push(`fold(${text}) LIKE fold(${pattern}) ESCAPE '\\'`);
  }
  return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

export async function listTraces(filter: TraceFilter & { page: number; pageSize: number }): Promise<Page<TraceSummary>> {
  const { sql, params } = where(filter);
  const total = (await query<{ n: number }>(`SELECT count(*) AS n FROM ai_traces t ${sql}`, params)).rows[0].n;
  const rows = (await query(`SELECT ${SUMMARY} ${FROM} ${sql} ORDER BY t.started_at DESC, t.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filter.pageSize, (filter.page - 1) * filter.pageSize])).rows;
  return { items: rows.map(toSummary), total, page: filter.page, pageSize: filter.pageSize };
}

export async function traceStats(filter: TraceFilter): Promise<TraceStats> {
  const { sql, params } = where(filter);
  const s = (await query(`SELECT count(*) AS traces, coalesce(sum(t.call_count), 0) AS calls, sum(t.total_tokens) AS tokens,
    sum(t.estimated_cost) AS cost, avg(t.duration_ms) AS latency, count(t.duration_ms) AS timed,
    sum(t.status = 'failed') AS failed, sum(t.retry_count > 0) AS retried, sum((t.warning_count + t.error_count) > 0) AS warned
    FROM ai_traces t ${sql}`, params)).rows[0];
  let p95: number | null = null;
  if (s.timed >= P95_MIN_SAMPLES) {
    const and = sql ? `${sql} AND` : 'WHERE';
    p95 = (await query<{ d: number }>(`SELECT t.duration_ms AS d FROM ai_traces t ${and} t.duration_ms IS NOT NULL ORDER BY t.duration_ms LIMIT 1 OFFSET $${params.length + 1}`,
      [...params, Math.ceil(s.timed * 0.95) - 1])).rows[0].d;
  }
  const and = sql ? `${sql} AND` : 'WHERE';
  const categories = (await query(`SELECT g.category, sum(g.token_count) AS tokens FROM ai_prompt_segments g JOIN ai_traces t ON t.id = g.trace_id
    ${and} g.included = 1 AND g.token_count IS NOT NULL GROUP BY g.category ORDER BY tokens DESC`, params)).rows;
  const rate = (n: number) => s.traces ? n / s.traces : null;
  return {
    traces: s.traces, calls: s.calls, totalTokens: s.tokens, estimatedCost: s.cost, currency: s.cost === null ? null : 'VND',
    averageLatencyMs: s.latency === null ? null : Math.round(s.latency), p95LatencyMs: p95,
    errorRate: rate(s.failed), retryRate: rate(s.retried), tracesWithWarnings: s.warned ?? 0,
    tokensByCategory: categories.map((c) => ({ category: c.category, tokens: c.tokens })),
    storageBytes: (await storageStats()).storageBytes,
  };
}

export async function facets() {
  const list = async (sql: string) => (await query<{ v: string }>(sql)).rows.map((r) => r.v);
  return {
    bots: await list('SELECT DISTINCT bot_id AS v FROM ai_traces ORDER BY v'),
    providers: await list('SELECT DISTINCT provider AS v FROM ai_model_calls ORDER BY v'),
    models: await list("SELECT DISTINCT model AS v FROM ai_model_calls WHERE model <> '' ORDER BY v"),
  };
}

export async function messageTraces(messageId: number, conversationId?: string): Promise<TraceSummary[]> {
  const rows = (await query(`SELECT ${SUMMARY} ${FROM} WHERE (t.outgoing_message_id = $1 OR t.incoming_message_id = $1)
    ${conversationId === undefined ? '' : 'AND t.conversation_id = $2'} ORDER BY t.started_at DESC LIMIT 20`,
    conversationId === undefined ? [messageId] : [messageId, conversationId])).rows;
  return rows.map(toSummary);
}

function toCall(r: Row): ModelCallSummary {
  return {
    id: r.id, traceId: r.trace_id, parentCallId: r.parent_call_id, sequence: r.sequence, attemptNumber: r.attempt_number,
    purpose: r.purpose, provider: r.provider, model: r.model, status: r.status, error: r.error, startedAt: r.started_at,
    completedAt: r.completed_at, durationMs: r.duration_ms, inputTokens: r.input_tokens, outputTokens: r.output_tokens,
    cachedTokens: r.cached_tokens, totalTokens: r.total_tokens, usageSource: r.usage_source,
    captureBoundary: r.capture_boundary, estimatedCost: r.estimated_cost,
  };
}

const CALL_SUMMARY = `id, trace_id, parent_call_id, sequence, attempt_number, purpose, provider, model, status, error, started_at,
  completed_at, duration_ms, input_tokens, output_tokens, cached_tokens, total_tokens, usage_source, capture_boundary, estimated_cost`;

export async function traceCalls(traceId: string): Promise<ModelCallSummary[]> {
  return (await query(`SELECT ${CALL_SUMMARY} FROM ai_model_calls WHERE trace_id = $1 ORDER BY sequence`, [traceId])).rows.map(toCall);
}

export async function callSegments(callId: string): Promise<PromptSegment[]> {
  return (await query('SELECT * FROM ai_prompt_segments WHERE call_id = $1 ORDER BY sequence', [callId])).rows.map((r) => ({
    id: r.id, callId: r.call_id, sequence: r.sequence, role: r.role, category: r.category, sourceType: r.source_type,
    sourceReference: r.source_reference, promptVersionId: r.prompt_version_id, content: r.content, tokenCount: r.token_count,
    tokenCountSource: r.token_count_source, included: !!r.included, exclusionReason: r.exclusion_reason, truncated: !!r.truncated,
    originalLength: r.original_length, finalLength: r.final_length, metadata: parsed(r.metadata, {}),
  }));
}

export async function callDetail(callId: string): Promise<ModelCallDetail | null> {
  const r = (await query(`SELECT ${CALL_SUMMARY}, parameters, request, response FROM ai_model_calls WHERE id = $1`, [callId])).rows[0];
  if (!r) return null;
  return { ...toCall(r), parameters: parsed(r.parameters, {}), request: parsed(r.request, null), response: parsed(r.response, null), segments: await callSegments(callId) };
}

export async function callExists(callId: string) {
  return (await query('SELECT 1 FROM ai_model_calls WHERE id = $1', [callId])).rows.length > 0;
}

async function diagnostics(traceId: string): Promise<Diagnostic[]> {
  return (await query(`SELECT * FROM ai_diagnostics WHERE trace_id = $1
    ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, rule_id, id`, [traceId])).rows.map((r) => ({
    id: r.id, ruleId: r.rule_id, severity: r.severity, title: r.title, description: r.description, evidence: r.evidence,
    relatedSegmentIds: parsed(r.related_segment_ids, []), callId: r.call_id, suggestion: r.suggestion, confidence: r.confidence,
    target: parsed(r.target, null),
  }));
}

export async function traceDetail(traceId: string): Promise<TraceDetail | null> {
  const r = (await query(`SELECT ${SUMMARY}, t.post_processed, t.final_message, t.timeline, t.retrieval, t.external, t.memory, t.tools, t.notes ${FROM} WHERE t.id = $1`, [traceId])).rows[0];
  if (!r) return null;
  return {
    ...toSummary(r), calls: await traceCalls(traceId), diagnostics: await diagnostics(traceId),
    timeline: parsed(r.timeline, []), retrieval: parsed(r.retrieval, []), external: parsed(r.external, []),
    memory: parsed(r.memory, null), tools: parsed(r.tools, []), notes: parsed(r.notes, []),
    postProcessed: r.post_processed, finalMessage: r.final_message,
  };
}

export async function deleteTrace(traceId: string) {
  return (await query('DELETE FROM ai_traces WHERE id = $1', [traceId])).rowCount;
}

export async function deleteTracesBefore(before: number) {
  return (await query('DELETE FROM ai_traces WHERE started_at < $1', [before])).rowCount;
}
