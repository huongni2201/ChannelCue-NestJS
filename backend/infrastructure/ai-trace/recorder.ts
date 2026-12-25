// API ghi nhận. Luật chung: lỗi của Inspector không bao giờ lọt ra người gọi; `fn`/`run` chạy đúng một lần,
// giá trị và lỗi của nó đi qua nguyên vẹn; không giữ tham chiếu tới đối tượng của người gọi.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type {
  ExternalDataRecord, MemoryRecord, PromptSegment, RetrievalRecord, ToolRecord, TraceOutcome,
} from '../../../shared/ai-inspector.js';
import { id } from '../util.js';
import { snapshot } from './limits.js';
import { saveRunning, saveTrace } from './persist.js';
import { effectiveLevel, getSettings, warnInspector } from './settings.js';
import type { CallBuffer, CallSpec, SegmentInput, ToolInput, TraceBuffer, TraceMeta } from './types.js';
import { estimateTokens } from './usage.js';

/** Trace bị bỏ do lấy mẫu: các lần gọi bên trong không tự tạo trace riêng. */
const SKIP = Symbol('skip');
type Store = TraceBuffer | typeof SKIP;
const context = new AsyncLocalStorage<Store>();

function safely<T>(work: () => T, fallback: T): T {
  try { return work(); } catch (error) { warnInspector('Ghi nhận AI trace lỗi', error); return fallback; }
}

/** Chụp lớn hơn trần lưu để việc làm sạch không bao giờ thấy một bí mật bị cắt đôi ở ranh giới. */
const copy = <T>(value: T): T => snapshot(value, getSettings().maxPayloadKB * 1024 * 4);

const failureText = (error: unknown) => String((error as Error)?.message ?? error).slice(0, 2000);

/** Trace đang mở của ngữ cảnh hiện tại. */
function open(): TraceBuffer | null {
  const store = context.getStore();
  return store && store !== SKIP && !store.closed && effectiveLevel() !== 'off' ? store : null;
}

function createBuffer(meta: TraceMeta): Store {
  if (Math.random() >= getSettings().sampleRate) return SKIP;
  return {
    id: id('trc'), correlationId: randomUUID(), level: effectiveLevel(), meta: copy(meta), startedAt: Date.now(), completedAt: null,
    failed: false, errorSummary: null, outcome: null, outgoingMessageId: null, postProcessed: null, finalMessage: null,
    calls: [], timeline: [], retrieval: [], external: [], memory: null, tools: [], notes: [], pending: 0, closed: false, persisted: false,
  };
}

/** Lượt không gọi model, không gửi tin, không dùng công cụ và không lỗi thì không đáng lưu. */
function submit(trace: TraceBuffer) {
  if (trace.calls.length || trace.tools.length || trace.outgoingMessageId !== null || trace.failed || trace.outcome === 'error') saveTrace(trace);
}

function close(trace: TraceBuffer, failure?: { error: unknown }) {
  if (failure) {
    trace.failed = true;
    trace.errorSummary = failureText(failure.error);
  }
  trace.closed = true;
  trace.completedAt = Date.now();
  if (!trace.pending) submit(trace);
}

export async function withTrace<T>(meta: TraceMeta, fn: () => T | Promise<T>): Promise<T> {
  const store = safely<Store | null>(() => {
    const current = context.getStore();
    if (effectiveLevel() === 'off' || current === SKIP || (current && !current.closed)) return null;
    return createBuffer(meta);
  }, null);
  if (store === null) return fn();
  if (store === SKIP) return context.run(SKIP, fn);
  try {
    const value = await context.run(store, fn);
    safely(() => close(store), undefined);
    return value;
  } catch (error) {
    safely(() => close(store, { error }), undefined);
    throw error;
  }
}

function segment(input: SegmentInput, callId: string, sequence: number): PromptSegment {
  const content = String(input.content ?? '');
  const included = input.included !== false;
  const tokens = estimateTokens(content);
  return {
    id: id('seg'), callId, sequence, role: input.role ?? null, category: input.category, sourceType: input.sourceType,
    sourceReference: input.sourceReference ?? null, promptVersionId: input.promptVersionId ?? null,
    content: copy(content), tokenCount: tokens, tokenCountSource: tokens === null ? 'unknown' : 'estimated',
    included, exclusionReason: input.exclusionReason ?? null, truncated: input.truncated ?? false,
    originalLength: input.originalLength ?? content.length, finalLength: included ? content.length : 0,
    metadata: copy(input.metadata ?? {}),
  };
}

function beginCall<T>(spec: CallSpec<T>, trace: TraceBuffer): CallBuffer {
  const previous = trace.calls.findLast((c) => c.purpose === spec.purpose);
  const retry = previous?.status === 'error';
  const call: CallBuffer = {
    id: id('call'), parentCallId: retry ? previous.id : null, sequence: trace.calls.length + 1,
    attemptNumber: retry ? previous.attemptNumber + 1 : 1,
    purpose: spec.purpose, provider: spec.provider, model: String(spec.model ?? ''), captureBoundary: spec.captureBoundary,
    status: 'ok', error: null, startedAt: Date.now(), completedAt: null,
    parameters: safely(() => copy(spec.parameters ?? {}), {}),
    request: safely(() => copy(spec.request()), '[không chụp được]'),
    response: null, usage: null, segments: [],
  };
  call.segments = safely(() => (spec.segments?.() ?? []).map((s, i) => segment(s, call.id, i + 1)), []);
  for (const tool of trace.tools) if (tool.parentCallId && !tool.nextCallId) tool.nextCallId = call.id;
  trace.calls.push(call);
  trace.pending++;
  if (trace.calls.length === 1) saveRunning(trace);
  return call;
}

function endCall<T>(spec: CallSpec<T>, trace: TraceBuffer, call: CallBuffer, settled: { result: T } | { error: unknown }) {
  call.completedAt = Date.now();
  try {
    if ('error' in settled) {
      call.status = 'error';
      call.error = failureText(settled.error);
    } else if (spec.describe) {
      const outcome = spec.describe(settled.result);
      call.response = copy({ raw: outcome.response ?? null, parsed: outcome.parsed ?? null, finishReason: outcome.finishReason ?? null, model: outcome.model ?? null });
      call.usage = outcome.usage ? copy(outcome.usage) : null;
      if (outcome.error) {
        call.status = 'error';
        call.error = String(outcome.error).slice(0, 2000);
      }
    }
  } finally {
    trace.pending--;
    if (trace.closed && !trace.pending) submit(trace);
  }
}

export async function recordCall<T>(spec: CallSpec<T>, run: () => T | Promise<T>): Promise<T> {
  const started = safely<{ trace: TraceBuffer; call: CallBuffer; own: boolean } | typeof SKIP | null>(() => {
    if (effectiveLevel() === 'off' || context.getStore() === SKIP) return null;
    const current = open();
    const trace = current ?? createBuffer({ botId: spec.botId ?? spec.source ?? 'unknown', source: spec.source ?? spec.purpose, executionType: spec.purpose });
    if (trace === SKIP) return SKIP;
    return { trace, call: beginCall(spec, trace), own: !current };
  }, null);
  if (started === null) return run();
  if (started === SKIP) return context.run(SKIP, run);

  const { trace, call, own } = started;
  const finish = (settled: { result: T } | { error: unknown }) => safely(() => {
    endCall(spec, trace, call, settled);
    if (own) close(trace);
  }, undefined);
  let result: T;
  try {
    result = await (own ? context.run(trace, run) : run());
  } catch (error) {
    finish({ error });
    throw error;
  }
  finish({ result });
  return result;
}

const add = (work: (trace: TraceBuffer) => void) => safely(() => {
  const trace = open();
  if (trace) work(trace);
}, undefined);

export function addRetrieval(record: RetrievalRecord) {
  add((trace) => {
    const data = copy(record);
    trace.retrieval.push({ ...data, chunks: data.chunks.map((c) => ({ ...c, tokenCount: c.tokenCount ?? estimateTokens(c.content ?? '') })) });
  });
}

export function addExternal(record: ExternalDataRecord) {
  add((trace) => {
    const data = copy(record);
    trace.external.push({ ...data, tokenCount: data.tokenCount ?? estimateTokens(data.includedText ?? '') });
  });
}

export function setMemory(record: MemoryRecord) {
  add((trace) => { trace.memory = copy(record); });
}

export function addTool(record: ToolInput) {
  add((trace) => {
    const tool: ToolRecord = {
      id: id('tool'), description: null, arguments: null, parentCallId: trace.calls.at(-1)?.id ?? null, nextCallId: null,
      requested: true, accepted: record.status !== 'rejected', executed: record.status === 'ok' || record.status === 'failed',
      status: 'ok', validation: null, durationMs: null, result: null, error: null, retryCount: 0,
      ...copy(record),
    };
    trace.tools.push(tool);
  });
}

export async function span<T>(name: string, label: string, fn: () => T | Promise<T>): Promise<T> {
  const trace = safely(open, null);
  if (!trace) return fn();
  const started = Date.now();
  const push = (status: 'ok' | 'error') => safely(() => {
    trace.timeline.push({ id: id('span'), name, label, startMs: started - trace.startedAt, durationMs: Date.now() - started, status });
  }, undefined);
  try {
    const value = await fn();
    push('ok');
    return value;
  } catch (error) {
    push('error');
    throw error;
  }
}

export function linkMessage(direction: 'incoming' | 'outgoing', messageId: number, text?: string | null) {
  add((trace) => {
    if (direction === 'incoming') trace.meta = { ...trace.meta, incomingMessageId: messageId };
    else {
      trace.outgoingMessageId = messageId;
      if (text !== undefined) trace.finalMessage = copy(text);
    }
  });
}

export function setOutcome(outcome: TraceOutcome, postProcessed?: string | null) {
  add((trace) => {
    trace.outcome = outcome;
    if (postProcessed !== undefined) trace.postProcessed = copy(postProcessed);
  });
}

export function addNote(text: string) {
  add((trace) => { if (!trace.notes.includes(text)) trace.notes.push(String(text)); });
}

/** false khi đang tắt hoặc lượt này không được lấy mẫu: người gọi có thể bỏ qua việc chuẩn bị dữ liệu. */
export function captureEnabled(): boolean {
  return effectiveLevel() !== 'off' && context.getStore() !== SKIP;
}
