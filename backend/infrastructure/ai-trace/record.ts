// Biến bản ghi trong RAM thành các hàng sẽ ghi đĩa: tính token/chi phí → làm sạch → chẩn đoán → bỏ nội dung
// (mức metadata) → giới hạn kích thước. Đây là đường duy nhất dẫn dữ liệu trace ra khỏi bộ nhớ.
import type { CaptureLevel, Diagnostic, InspectorSettings, TraceOutcome, TraceStatus, UsageSource } from '../../../shared/ai-inspector.js';
import { diagnose } from './diagnostics.js';
import { byteLength, capString, fit, fitPayload } from './limits.js';
import { createRedactor, maskPersonal } from './redact.js';
import { warnInspector } from './settings.js';
import type { CallBuffer, TraceBuffer } from './types.js';
import { addKnown, callCost, callUsage, type Usage } from './usage.js';
import type { UsageRate } from '../ai-usage.js';

type Content = ReturnType<typeof contentOf>;
type RecordCall = CallBuffer & Usage & { estimatedCost: number | null };

/** Mọi phần có thể chứa nội dung; `meta` chỉ có mã định danh và tên do ứng dụng đặt. */
function contentOf(buffer: TraceBuffer, rates: UsageRate[]) {
  const calls: RecordCall[] = buffer.calls.map((call) => {
    const usage = callUsage(call);
    return { ...call, ...usage, estimatedCost: callCost(rates, call.provider, call.model, usage.totalTokens) };
  });
  const { retrieval, external, memory, tools, timeline, notes, postProcessed, finalMessage, errorSummary } = buffer;
  return { calls, retrieval, external, memory, tools, timeline, notes, postProcessed, finalMessage, errorSummary };
}

function redactContent(data: Content): Content {
  const personal = data.calls.flatMap((c) => c.segments).filter((s) => s.category === 'customer_profile').map((s) => s.content ?? '');
  const redactor = createRedactor([data], personal);
  const text = (value: string | null) => value === null ? null : redactor.text(value);
  const value = <T>(input: T) => redactor.value(input) as T;
  return {
    calls: data.calls.map((call) => ({
      ...call,
      model: redactor.text(call.model),
      error: text(call.error),
      parameters: value(call.parameters),
      request: value(call.request),
      response: value(call.response),
      segments: call.segments.map((s) => ({
        ...s,
        sourceType: redactor.text(s.sourceType),
        sourceReference: text(s.sourceReference),
        exclusionReason: text(s.exclusionReason),
        metadata: value(s.metadata),
        content: text(s.content !== null && (s.category === 'memory' || s.category === 'customer_profile') ? maskPersonal(s.content) : s.content),
      })),
    })),
    retrieval: value(data.retrieval),
    external: value(data.external),
    memory: value(data.memory),
    tools: value(data.tools),
    timeline: value(data.timeline),
    notes: value(data.notes),
    postProcessed: text(data.postProcessed),
    finalMessage: text(data.finalMessage),
    errorSummary: text(data.errorSummary),
  };
}

const smallValues = (input: Record<string, unknown>) => Object.fromEntries(Object.entries(input)
  .filter(([, v]) => v === null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 60)));

/** Bỏ toàn bộ nội dung. `untrusted` = chưa làm sạch được: bỏ cả chuỗi lỗi, ghi chú và nhãn nguồn tự do. */
function stripContent(data: Content, untrusted: boolean): Content {
  const error = (value: string | null) => value === null ? null : untrusted ? 'Có lỗi (nội dung không được lưu)' : value.slice(0, 200);
  return {
    calls: data.calls.map((call) => ({
      ...call,
      error: error(call.error),
      parameters: untrusted ? {} : smallValues(call.parameters),
      request: null,
      response: call.response && { raw: null, parsed: null, finishReason: untrusted ? null : call.response.finishReason, model: untrusted ? null : call.response.model },
      segments: call.segments.map((s) => ({
        ...s, content: null,
        metadata: untrusted ? {} : smallValues(s.metadata),
        sourceReference: untrusted ? null : s.sourceReference,
        exclusionReason: untrusted ? null : s.exclusionReason,
      })),
    })),
    retrieval: data.retrieval.map((r) => ({
      ...r, originalQuery: null, searchQuery: null, rewrittenKeywords: [], error: error(r.error),
      method: untrusted ? '' : r.method,
      chunks: r.chunks.map((c) => ({ ...c, content: null, source: untrusted ? '' : c.source, chunkId: untrusted ? null : c.chunkId, exclusionReason: untrusted ? null : c.exclusionReason })),
    })),
    external: data.external.map((e) => ({
      ...e, records: null, includedText: null, error: error(e.error),
      fields: untrusted ? [] : e.fields, source: untrusted ? '' : e.source, operation: untrusted ? '' : e.operation,
    })),
    memory: data.memory && {
      ...data.memory, summary: null, customerMemory: null, customerProfile: null, budget: untrusted ? null : data.memory.budget,
      history: data.memory.history.map((h) => ({ ...h, text: null, exclusionReason: untrusted ? null : h.exclusionReason })),
    },
    tools: data.tools.map((t) => ({ ...t, name: untrusted ? '' : t.name, description: null, arguments: null, result: null, validation: null, error: error(t.error) })),
    timeline: untrusted ? data.timeline.map((s) => ({ ...s, name: 'step', label: 'Bước' })) : data.timeline,
    notes: untrusted ? ['Làm sạch dữ liệu lỗi: chỉ lưu số liệu, không lưu nội dung.'] : data.notes,
    postProcessed: null,
    finalMessage: null,
    errorSummary: error(data.errorSummary),
  };
}

/** Cắt từng trường theo maxPayloadKB, rồi bỏ dần trường lớn nhất tới khi cả trace dưới maxTraceKB. */
function limitContent(data: Content, settings: InspectorSettings): { data: Content; truncated: boolean } {
  const max = settings.maxPayloadKB * 1024;
  let truncated = false;
  const mark = <T>(before: T, after: T): T => { if (before !== after) truncated = true; return after; };
  const string = (value: string | null) => value === null ? null : mark(value, capString(value, max));
  const out: Content = {
    ...data,
    calls: data.calls.map((call) => ({
      ...call,
      parameters: mark(call.parameters, fit(call.parameters, max)),
      request: mark(call.request, fitPayload(call.request, max)),
      response: call.response && { ...call.response, raw: mark(call.response.raw, fitPayload(call.response.raw, max)), parsed: string(call.response.parsed) },
      segments: call.segments.map((s) => {
        const content = string(s.content);
        return content === s.content ? s : { ...s, content, metadata: { ...s.metadata, storageTruncated: true } };
      }),
    })),
    retrieval: mark(data.retrieval, fit(data.retrieval, max)),
    external: mark(data.external, fit(data.external, max)),
    memory: mark(data.memory, fit(data.memory, max)),
    tools: mark(data.tools, fit(data.tools, max)),
    timeline: mark(data.timeline, fit(data.timeline, max)),
    notes: mark(data.notes, fit(data.notes, max)),
    postProcessed: string(data.postProcessed),
    finalMessage: string(data.finalMessage),
  };

  const limit = settings.maxTraceKB * 1024;
  let total = byteLength(out);
  if (total <= limit) return { data: out, truncated };
  const drops: { size: number; drop: () => void }[] = [];
  const add = <T extends object, K extends keyof T>(target: T, key: K, smaller: (value: T[K]) => T[K]) => {
    const value = target[key];
    if (value === null || value === undefined) return;
    drops.push({ size: byteLength(value), drop: () => { const next = smaller(value); total -= byteLength(value) - byteLength(next); target[key] = next; } });
  };
  const omitted = (value: unknown) => ({ truncated: true, originalLength: JSON.stringify(value).length });
  for (const call of out.calls) {
    add(call, 'request', omitted);
    if (call.response) { add(call.response, 'raw', omitted); add(call.response, 'parsed', () => null); }
    for (const segment of call.segments) add(segment, 'content', () => { segment.metadata = { ...segment.metadata, storageTruncated: true }; return null; });
  }
  for (const key of ['retrieval', 'external', 'memory', 'tools', 'timeline', 'notes'] as const) add(out, key, (value) => fit(value, 1024) as never);
  for (const item of drops.sort((a, b) => b.size - a.size)) {
    if (total <= limit) break;
    item.drop();
    truncated = true;
  }
  return { data: out, truncated };
}

export interface TraceRecords {
  trace: Record<string, unknown>;
  calls: Record<string, unknown>[];
  segments: Record<string, unknown>[];
  diagnostics: Record<string, unknown>[];
}

const json = (value: unknown) => value === null || value === undefined ? null : JSON.stringify(value);

export function headerRow(buffer: TraceBuffer, settings: InspectorSettings, level: CaptureLevel = buffer.level) {
  const { meta } = buffer;
  return {
    id: buffer.id, correlation_id: buffer.correlationId, bot_id: meta.botId, source: meta.source, execution_type: meta.executionType,
    channel: meta.channel ?? null, conversation_id: meta.conversationId ?? null, incoming_message_id: meta.incomingMessageId ?? null,
    started_at: buffer.startedAt, prompt_version_id: meta.promptVersionId ?? null, capture_level: level,
    expires_at: buffer.startedAt + settings.retentionDays * 86_400_000,
  };
}

export function buildRecords(buffer: TraceBuffer, settings: InspectorSettings, rates: UsageRate[]): TraceRecords {
  const raw = contentOf(buffer, rates);
  let level: CaptureLevel = buffer.level;
  let data: Content;
  let failed = false;
  try {
    data = redactContent(raw);
  } catch (error) {
    warnInspector('Làm sạch trace lỗi, chỉ lưu metadata', error);
    failed = true;
    level = 'metadata';
    data = stripContent(raw, true);
  }

  // Người gọi không nói kết cục mà lần gọi cuối lỗi (kể cả lỗi trả về không ném) thì coi là lỗi.
  const callFailed = buffer.calls.at(-1)?.status === 'error';
  const outcome: TraceOutcome = buffer.outcome ?? (buffer.failed || callFailed ? 'error' : buffer.calls.length ? 'ai' : 'none');
  const status: TraceStatus = buffer.failed || outcome === 'error' ? 'failed' : 'completed';
  const diagnostics: Diagnostic[] = diagnose({
    botId: buffer.meta.botId, status, outcome, promptVersionId: buffer.meta.promptVersionId ?? null,
    tokenBudget: settings.tokenBudget, externalStaleMinutes: settings.externalStaleMinutes ?? 0,
    calls: data.calls, retrieval: data.retrieval, external: data.external, memory: data.memory, tools: data.tools, timeline: data.timeline,
  }, level === 'redacted');

  if (level === 'metadata' && !failed) data = stripContent(data, false);
  const limited = limitContent(data, settings);
  data = limited.data;

  const calls = data.calls;
  const main = calls.findLast((c) => c.status === 'ok') ?? calls.at(-1);
  const sources = new Set(calls.map((c) => c.usageSource));
  const usageSource: UsageSource = sources.size === 1 ? [...sources][0] : sources.size ? 'estimated' : 'unknown';
  const last = calls.at(-1);
  const completedAt = buffer.completedAt ?? Date.now();

  const trace: Record<string, unknown> = {
    ...headerRow(buffer, settings, level),
    outcome, status,
    outgoing_message_id: buffer.outgoingMessageId,
    incoming_message_id: buffer.meta.incomingMessageId ?? null,
    completed_at: completedAt, duration_ms: completedAt - buffer.startedAt,
    provider: main?.provider ?? null, model: main?.model ?? null,
    input_tokens: addKnown(calls.map((c) => c.inputTokens)), output_tokens: addKnown(calls.map((c) => c.outputTokens)),
    cached_tokens: addKnown(calls.map((c) => c.cachedTokens)), total_tokens: addKnown(calls.map((c) => c.totalTokens)),
    usage_source: usageSource, estimated_cost: addKnown(calls.map((c) => c.estimatedCost)),
    call_count: calls.length, retry_count: calls.filter((c) => c.attemptNumber > 1).length, tool_count: data.tools.length,
    warning_count: diagnostics.filter((d) => d.severity === 'warning').length,
    error_count: diagnostics.filter((d) => d.severity === 'error').length,
    error_summary: (data.errorSummary ?? (status === 'failed' || last?.status === 'error' ? last?.error : null))?.slice(0, 300) ?? null,
    redacted: level === 'redacted', truncated: limited.truncated,
    post_processed: data.postProcessed, final_message: data.finalMessage,
    timeline: json(data.timeline), retrieval: json(data.retrieval), external: json(data.external), memory: json(data.memory),
    tools: json(data.tools), notes: json(data.notes),
  };

  const records: TraceRecords = {
    trace,
    calls: calls.map((c) => ({
      id: c.id, trace_id: buffer.id, parent_call_id: c.parentCallId, sequence: c.sequence, attempt_number: c.attemptNumber,
      purpose: c.purpose, provider: c.provider, model: c.model, status: c.status, error: c.error,
      started_at: c.startedAt, completed_at: c.completedAt, duration_ms: c.completedAt === null ? null : c.completedAt - c.startedAt,
      input_tokens: c.inputTokens, output_tokens: c.outputTokens, cached_tokens: c.cachedTokens, total_tokens: c.totalTokens,
      usage_source: c.usageSource, capture_boundary: c.captureBoundary, estimated_cost: c.estimatedCost,
      parameters: json(c.parameters), request: json(c.request), response: json(c.response),
    })),
    segments: calls.flatMap((c) => c.segments.map((s) => ({
      id: s.id, trace_id: buffer.id, call_id: c.id, sequence: s.sequence, role: s.role?.slice(0, 40) ?? null, category: s.category,
      source_type: s.sourceType, source_reference: s.sourceReference, prompt_version_id: s.promptVersionId, content: s.content,
      token_count: s.tokenCount, token_count_source: s.tokenCountSource, included: s.included, exclusion_reason: s.exclusionReason,
      truncated: s.truncated, original_length: s.originalLength, final_length: s.finalLength, metadata: json(s.metadata),
    }))),
    diagnostics: diagnostics.map((d) => ({
      id: d.id, trace_id: buffer.id, rule_id: d.ruleId, severity: d.severity, title: d.title, description: d.description,
      evidence: d.evidence, related_segment_ids: json(d.relatedSegmentIds), call_id: d.callId, suggestion: d.suggestion,
      confidence: d.confidence, target: json(d.target),
    })),
  };
  trace.bytes = byteLength(records);
  return records;
}
