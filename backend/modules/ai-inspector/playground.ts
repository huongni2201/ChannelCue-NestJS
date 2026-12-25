// Playground: bản sao độc lập. Preview/mock không gọi AI; live tắt mặc định và đi thẳng transport của module sở hữu,
// không qua luồng trả lời khách nên không gửi tin, không ghi hộp thư/bộ nhớ/đơn.
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import type { PlaygroundDraft, PlaygroundResult, PromptSegment, RunMode } from '../../../shared/ai-inspector.js';
import {
  callCost, createRedactor, diagnose, estimateTokens, getSettings, userRates, withTrace, type PromptPreview,
} from '../../infrastructure/ai-trace/index.js';
import * as store from './queries.js';
import { requireOwner } from './prompt-versions.js';

const short = z.string().max(2000);
export const draftSchema = z.object({
  scope: z.string().max(100),
  message: z.string().max(8000),
  persona: z.string().max(8000),
  businessProfile: z.record(z.string().max(100), short).nullable(),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: short })).max(50),
  historyLimit: z.number().int().min(0).max(50),
  passages: z.array(z.object({ source: z.string().max(300), text: z.string().max(8000), enabled: z.boolean() })).max(20),
  memory: z.record(z.string().max(100), short),
  senderName: z.string().max(200),
  channel: z.string().max(50),
  model: z.string().max(200),
  maxTokens: z.number().int().min(0).max(100_000),
  temperature: z.number().min(0).max(2).nullable(),
  toolResults: z.record(z.string().max(100), z.unknown()),
}).partial();

const toSegment = (s: PromptPreview['segments'][number], i: number): PromptSegment => {
  const content = String(s.content ?? '');
  const included = s.included !== false;
  const tokens = estimateTokens(content);
  return {
    id: `preview_${i + 1}`, callId: null, sequence: i + 1, role: s.role ?? null, category: s.category, sourceType: s.sourceType,
    sourceReference: s.sourceReference ?? null, promptVersionId: s.promptVersionId ?? null, content, tokenCount: tokens,
    tokenCountSource: tokens === null ? 'unknown' : 'estimated', included, exclusionReason: s.exclusionReason ?? null,
    truncated: s.truncated ?? false, originalLength: s.originalLength ?? content.length, finalLength: included ? content.length : 0,
    metadata: s.metadata ?? {},
  };
};

export const MOCK_REPLY = '[MOCK] Phản hồi giả lập — không phải model trả lời.';

export async function runDraft(draft: Partial<PlaygroundDraft> & { scope: string }, mode: RunMode, options: { mockResponse?: string | null; confirmLive?: boolean } = {}): Promise<PlaygroundResult> {
  const owner = requireOwner(draft.scope);
  const startedAt = Date.now();
  let run: PromptPreview & { response?: string; inputTokens?: number | null; outputTokens?: number | null };
  if (mode === 'live') {
    if (!getSettings().liveTestEnabled || options.confirmLive !== true) throw new ForbiddenException('Live AI Test đang tắt hoặc chưa được xác nhận.');
    if (!owner.live) throw new BadRequestException('Prompt này không hỗ trợ chạy thật');
    const live = owner.live;
    try { run = await withTrace({ botId: owner.botId, source: 'playground', executionType: 'playground' }, () => live(draft)); }
    // Lỗi của nhà cung cấp có thể lặp lại khoá đã gửi.
    catch (error) { throw new BadRequestException(`Gọi model lỗi: ${createRedactor().text((error as Error).message).slice(0, 200)}`); }
  } else run = await owner.preview(draft);

  const segments = run.segments.map(toSegment);
  const response = mode === 'preview' ? null : mode === 'mock' ? options.mockResponse || MOCK_REPLY : run.response ?? null;
  const fromProvider = mode === 'live' && run.inputTokens != null;
  const inputTokens = fromProvider ? run.inputTokens! : segments.filter((s) => s.included).reduce((n, s) => n + (s.tokenCount ?? 0), 0) || null;
  const outputTokens = fromProvider ? run.outputTokens ?? null : response === null ? null : estimateTokens(response);
  const total = inputTokens === null ? null : inputTokens + (outputTokens ?? 0);
  const diagnostics = diagnose({
    botId: owner.botId, status: 'completed', outcome: 'ai', promptVersionId: null, tokenBudget: getSettings().tokenBudget, externalStaleMinutes: 0,
    calls: [{ id: 'preview', purpose: 'preview', attemptNumber: 1, status: 'ok', error: null, inputTokens, usageSource: fromProvider ? 'provider' : 'estimated', segments }],
    retrieval: [], external: [], memory: null, tools: [], timeline: [],
  }, true).map((d) => ({ ...d, callId: null }));
  return {
    mode, request: run.request, segments, response, mock: mode === 'mock', inputTokens, outputTokens,
    usageSource: fromProvider ? 'provider' : inputTokens === null ? 'unknown' : 'estimated', durationMs: Date.now() - startedAt,
    estimatedCost: mode === 'live' ? callCost(userRates(), run.provider, run.model, total) : null, diagnostics,
    notes: [
      ...run.notes,
      ...(mode === 'mock' ? ['Phản hồi là dữ liệu giả: không dùng để đánh giá chất lượng model.'] : []),
      ...(draft.toolResults && Object.keys(draft.toolResults).length ? ['Kết quả công cụ giả không được đưa vào prompt: đường gọi này không có công cụ.'] : []),
      ...(draft.temperature != null ? ['Đường gọi này không hỗ trợ temperature.'] : []),
    ],
  };
}

const BASE: Omit<PlaygroundDraft, 'scope'> = {
  message: '', persona: '', businessProfile: null, history: [], historyLimit: 6, passages: [], memory: {}, senderName: '', channel: 'web',
  model: '', maxTokens: 800, temperature: null, toolResults: {},
};

/** Bản nháp mới từ cấu hình hiện tại, hoặc từ phần đã làm sạch của một trace. Không sửa trace. */
export async function newDraft(input: { scope?: string; traceId?: string }): Promise<{ draft: PlaygroundDraft; notes: string[] }> {
  const notes: string[] = [];
  const trace = input.traceId ? await store.traceDetail(input.traceId) : null;
  if (input.traceId && !trace) throw new BadRequestException('Không tìm thấy trace');
  const scope = input.scope || (trace?.botId.startsWith('social') ? 'social.chatbot-persona' : 'chat-hub.persona');
  const owner = requireOwner(scope);
  const draft: PlaygroundDraft = { ...BASE, ...owner.defaults(), scope };
  if (!trace) return { draft, notes: ['Bản nháp dựng từ cấu hình hiện tại. Playground không tự tra kho: thêm đoạn tài liệu nếu cần thử.'] };

  const call = trace.calls.findLast((c) => c.purpose === 'tra-loi') ?? trace.calls.at(-1);
  const segments = call ? await store.callSegments(call.id) : [];
  const withContent = segments.filter((s) => s.content !== null);
  if (!withContent.length) return { draft, notes: ['Trace chỉ có metadata (hoặc không có lần gọi model): nội dung dựng từ cấu hình hiện tại.'] };
  const one = (test: (s: PromptSegment) => boolean) => withContent.find(test)?.content ?? '';
  const passages = withContent.filter((s) => s.category === 'rag' || s.category === 'external_data')
    .map((s) => ({ source: s.sourceReference ?? s.sourceType, text: s.content!, enabled: s.included }));
  draft.message = one((s) => s.category === 'user_message');
  draft.persona = one((s) => s.sourceType === owner.sourceType) || draft.persona;
  draft.history = withContent.filter((s) => s.category === 'history').map((s) => ({ role: s.role === 'assistant' ? 'assistant' : 'user', content: s.content! }));
  draft.passages = passages;
  draft.memory = trace.memory?.customerMemory ?? {};
  draft.channel = trace.channel ?? draft.channel;
  draft.model = call?.model || draft.model;
  notes.push('Dựng từ nội dung đã làm sạch của trace: thông tin bị che sẽ khác bản thật.', 'Hồ sơ doanh nghiệp và các cấu hình còn lại lấy theo hiện tại.');
  return { draft, notes };
}
