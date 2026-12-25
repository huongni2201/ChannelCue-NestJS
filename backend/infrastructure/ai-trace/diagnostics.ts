// Luật chẩn đoán PROMPT_001..024: hàm thuần, không gọi AI, chỉ phát khi trace có đủ dữ liệu để kết luận.
// `evidence` không chứa nội dung prompt; trích dẫn nội dung để riêng ở `quote` (chỉ giữ ở mức redacted).
import type {
  Diagnostic, ExternalDataRecord, InspectorTab, MemoryRecord, PromptSegment, RetrievalRecord, SegmentCategory,
  TimelineSpan, ToolRecord, TraceOutcome, TraceStatus, UsageSource,
} from '../../../shared/ai-inspector.js';
import { dashboardPath } from '../../../shared/nav.js';
import { id } from '../util.js';

export interface DiagnosisCall {
  id: string;
  purpose: string;
  attemptNumber: number;
  status: 'ok' | 'error';
  error: string | null;
  inputTokens: number | null;
  usageSource: UsageSource;
  segments: PromptSegment[];
}

export interface DiagnosisInput {
  botId: string;
  status: TraceStatus;
  outcome: TraceOutcome;
  promptVersionId: string | null;
  tokenBudget: number;
  externalStaleMinutes: number;
  calls: DiagnosisCall[];
  retrieval: RetrievalRecord[];
  external: ExternalDataRecord[];
  memory: MemoryRecord | null;
  tools: ToolRecord[];
  timeline: TimelineSpan[];
}

interface Hit {
  evidence: string;
  quote?: string;
  segments?: string[];
  callId?: string | null;
  severity?: Diagnostic['severity'];
  confidence?: Diagnostic['confidence'];
}

interface Rule {
  title: string;
  description: string;
  suggestion: string;
  severity: Diagnostic['severity'];
  confidence: Diagnostic['confidence'];
  tab: InspectorTab;
  /** Trang cấu hình liên quan khi trace thuộc Kênh Chat. */
  chatPage?: string;
  run(t: DiagnosisInput): Hit[];
}

const SYSTEM: SegmentCategory[] = ['system', 'developer', 'default_instruction', 'business_rule', 'output_contract', 'fallback_instruction'];
const CUSTOM: SegmentCategory[] = ['custom_instruction', 'persona'];
const INSTRUCTION = [...SYSTEM, ...CUSTOM];
const TOOL_TOKENS_MAX = 2000;
const TOOL_TOKENS_SHARE = 0.3;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/^[\s\-*•\d.)]+|[\s.;,!?]+$/g, '').trim();
const units = (s: string) => s.split(/\n+|(?<=[.!?;])\s+/).map(norm).filter((u) => u.length >= 20);
const clip = (s: string) => s.length > 120 ? `${s.slice(0, 120)}…` : s;
const sent = (segments: PromptSegment[], categories?: SegmentCategory[]) =>
  segments.filter((s) => s.included && s.content !== null && (!categories || categories.includes(s.category)));
const perCall = (t: DiagnosisInput, fn: (call: DiagnosisCall) => Hit | Hit[] | null): Hit[] => t.calls.flatMap((call) => fn(call) ?? []);

/** Gom theo khoá; trả các nhóm có từ hai phần tử. */
function repeated<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k) groups.set(k, [...groups.get(k) ?? [], item]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

const unitsOf = (segments: PromptSegment[]) => segments.flatMap((s) => units(s.content!).map((unit) => ({ unit, segment: s.id })));
const ids = (items: { segment: string }[]) => [...new Set(items.map((i) => i.segment))];

/** Đoạn có nội dung khớp mẫu → một hit mỗi đoạn. */
const matching = (t: DiagnosisInput, include: (s: PromptSegment) => boolean, pattern: RegExp, evidence: (s: PromptSegment, n: number) => string) =>
  perCall(t, (call) => sent(call.segments).filter(include).flatMap((s) => {
    const found = [...s.content!.matchAll(pattern)];
    if (!found.length) return [];
    const at = found[0].index;
    return [{ evidence: evidence(s, found.length), quote: clip(s.content!.slice(Math.max(0, at - 30), at + 60)), segments: [s.id], callId: call.id }];
  }));

const NEGATION = /(?<![\p{L}])(không được|không|đừng|cấm|chớ|never|don't|do not)(?![\p{L}])/giu;
const MODAL = new Set(['phải', 'luôn', 'hãy', 'nên', 'được', 'tuyệt', 'đối', 'always', 'must', 'should', 'please', 'và', 'khi', 'cho']);
const words = (unit: string) => new Set(unit.replace(NEGATION, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !MODAL.has(w)));

/** Xung đột theo heuristic có giới hạn (tối đa 150 câu): phủ định ngược nhau, giới hạn số khác nhau, cách xưng khác nhau. */
function conflicts(call: DiagnosisCall): Hit[] {
  const list = unitsOf(sent(call.segments, INSTRUCTION)).slice(0, 150)
    .map((u) => ({ ...u, negated: new RegExp(NEGATION.source, 'iu').test(u.unit), words: words(u.unit.slice(0, 300)) }));
  const hit = (evidence: string, a: { unit: string; segment: string }, b: { unit: string; segment: string }, confidence: Diagnostic['confidence']): Hit =>
    ({ evidence, quote: `${clip(a.unit)} ⇔ ${clip(b.unit)}`, segments: ids([a, b]), callId: call.id, confidence });
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.negated === b.negated || a.words.size < 3 || b.words.size < 3) continue;
      const shared = [...a.words].filter((w) => b.words.has(w)).length;
      if (shared / (a.words.size + b.words.size - shared) >= 0.7) return [hit('Một chỉ dẫn yêu cầu, một chỉ dẫn cấm cùng một việc', a, b, 'medium')];
    }
  }
  const all = sent(call.segments, INSTRUCTION).map((s) => ({ segment: s.id, unit: norm(s.content!) }));
  const values = (pattern: RegExp, keyOf: (m: RegExpMatchArray) => [string, string]) =>
    all.flatMap((s) => [...s.unit.matchAll(pattern)].map((m) => ({ ...s, unit: m[0], key: keyOf(m)[0], value: keyOf(m)[1] })));
  const limits = values(/(tối đa|không quá|dưới|ít nhất|tối thiểu) (\d+) (câu|từ|chữ|ký tự|dòng|emoji)/g, (m) => [`${/ít|thiểu/.test(m[1]) ? 'min' : 'max'}:${m[3]}`, m[2]]);
  const pronouns = values(/xưng (?:là )?(em|mình|tôi|shop|chị|anh)(?![\p{L}])/gu, (m) => ['xưng', m[1]]);
  return [limits, pronouns].flatMap((found) => {
    for (const a of found) {
      const b = found.find((x) => x.key === a.key && x.value !== a.value);
      if (b) return [hit(a.key === 'xưng' ? 'Hai cách xưng hô khác nhau' : 'Hai giới hạn độ dài khác nhau cho cùng một đơn vị', a, b, 'low')];
    }
    return [];
  });
}

export const RULES: Record<string, Rule> = {
  PROMPT_001: {
    title: 'Chỉ dẫn hệ thống bị lặp', severity: 'warning', confidence: 'high', tab: 'prompt',
    description: 'Cùng một chỉ dẫn hệ thống xuất hiện nhiều lần trong một lần gọi, tốn token và dễ gây lệch trọng tâm.',
    suggestion: 'Giữ một bản, bỏ các bản lặp ở nguồn tạo prompt.',
    run: (t) => perCall(t, (call) => {
      const groups = repeated(unitsOf(sent(call.segments, SYSTEM)), (u) => u.unit);
      return groups.length ? { evidence: `${groups.length} chỉ dẫn hệ thống lặp lại`, quote: clip(groups[0][0].unit), segments: ids(groups.flat()), callId: call.id } : null;
    }),
  },
  PROMPT_002: {
    title: 'Chỉ dẫn tự cấu hình bị lặp', severity: 'warning', confidence: 'high', tab: 'prompt',
    description: 'Chỉ dẫn bạn cấu hình bị lặp, hoặc trùng với chỉ dẫn hệ thống đã có sẵn.',
    suggestion: 'Xoá câu trùng khỏi phần cấu hình.',
    run: (t) => perCall(t, (call) => {
      const system = new Set(unitsOf(sent(call.segments, SYSTEM)).map((u) => u.unit));
      const custom = unitsOf(sent(call.segments, CUSTOM));
      const dup = [...repeated(custom, (u) => u.unit).map((g) => g[0]), ...custom.filter((u) => system.has(u.unit))];
      const found = new Set(dup.map((u) => u.unit));
      return found.size ? { evidence: `${found.size} chỉ dẫn tự cấu hình bị lặp`, quote: clip(dup[0].unit), segments: ids(custom.filter((u) => found.has(u.unit))), callId: call.id } : null;
    }),
  },
  PROMPT_003: {
    title: 'Chỉ dẫn tự cấu hình để trống', severity: 'warning', confidence: 'high', tab: 'prompt', chatPage: 'chat-hub:reply-settings',
    description: 'Phần giọng điệu/chỉ dẫn riêng được đưa vào prompt nhưng không có nội dung.',
    suggestion: 'Điền chỉ dẫn ở trang cấu hình hoặc bỏ phần này.',
    run: (t) => perCall(t, (call) => call.segments.filter((s) => CUSTOM.includes(s.category) && s.content !== null && !s.content.trim())
      .map((s) => ({ evidence: `Đoạn ${s.sourceType} rỗng`, segments: [s.id], callId: call.id }))),
  },
  PROMPT_004: {
    title: 'Còn biến mẫu chưa được thay', severity: 'error', confidence: 'high', tab: 'prompt',
    description: 'Prompt gửi đi còn ký hiệu biến như {{ten}} hoặc ${ten}.',
    suggestion: 'Truyền đủ biến khi dựng prompt, hoặc sửa tên biến trong mẫu.',
    run: (t) => matching(t, (s) => s.category !== 'user_message' && s.category !== 'history', /\{\{\s*[\p{L}\p{N}_.|-]+\s*\}\}|\$\{[\p{L}\p{N}_.]+\}/gu,
      (s, n) => `Còn ${n} biến chưa thay trong ${s.sourceType}`),
  },
  PROMPT_005: {
    title: 'Có "undefined"/"null" trong nội dung', severity: 'warning', confidence: 'medium', tab: 'prompt',
    description: 'Giá trị thiếu bị ghép thẳng vào prompt thành chữ "undefined" hoặc "null".',
    suggestion: 'Bỏ dòng đó khi giá trị không có.',
    run: (t) => matching(t, (s) => !['user_message', 'history', 'tool_result', 'tool_definition', 'output_contract'].includes(s.category),
      /\bundefined\b|\bNaN\b|(?<=[:=][ \t]{0,4})null\b|^[ \t]*null[ \t]*$/gm, (s, n) => `${n} giá trị thiếu trong ${s.sourceType}`),
  },
  PROMPT_006: {
    title: 'Có "[object Object]" trong prompt', severity: 'error', confidence: 'high', tab: 'prompt',
    description: 'Một đối tượng bị chuyển thành chuỗi sai cách nên model không đọc được dữ liệu.',
    suggestion: 'Định dạng đối tượng thành văn bản hoặc JSON trước khi ghép.',
    run: (t) => matching(t, (s) => s.category !== 'user_message' && s.category !== 'history', /\[object Object\]/g,
      (s, n) => `${n} chỗ "[object Object]" trong ${s.sourceType}`),
  },
  PROMPT_007: {
    title: 'Tin của khách bị gửi trùng', severity: 'warning', confidence: 'medium', tab: 'messages',
    description: 'Câu khách vừa hỏi xuất hiện thêm một lần nữa trong cùng lần gọi.',
    suggestion: 'Loại tin hiện tại khỏi phần lịch sử trước khi gửi.',
    run: (t) => perCall(t, (call) => {
      const user = sent(call.segments, ['user_message']).filter((s) => norm(s.content!));
      const twice = repeated(user, (s) => norm(s.content!))[0];
      if (twice) return { evidence: 'Hai đoạn tin khách giống hệt nhau', quote: clip(twice[0].content!), segments: twice.map((s) => s.id), callId: call.id, confidence: 'high' };
      // Chỉ xét các tin khách ở cuối lịch sử (chưa được trả lời): hỏi lại một câu cũ là bình thường.
      const history = sent(call.segments, ['history']);
      const recent = history.slice(history.findLastIndex((s) => !!s.role && !['user', 'customer'].includes(s.role)) + 1);
      const echo = user.flatMap((u) => recent.filter((h) => norm(h.content!) === norm(u.content!)).map((h) => [u, h]))[0];
      return echo ? { evidence: 'Tin khách hiện tại cũng nằm ở cuối lịch sử', quote: clip(echo[0].content!), segments: echo.map((s) => s.id), callId: call.id } : null;
    }),
  },
  PROMPT_008: {
    title: 'Lịch sử hội thoại bị lặp', severity: 'warning', confidence: 'medium', tab: 'messages',
    description: 'Cùng một tin trong lịch sử được gửi nhiều lần.',
    suggestion: 'Khử trùng lịch sử trước khi ghép, kiểm tra việc ghi tin hai lần.',
    run: (t) => {
      const hits = perCall(t, (call) => {
        const groups = repeated(sent(call.segments, ['history']).filter((s) => norm(s.content!).length >= 20), (s) => `${s.role}|${norm(s.content!)}`);
        return groups.length ? { evidence: `${groups.length} tin lịch sử bị lặp`, quote: clip(groups[0][0].content!), segments: groups.flat().map((s) => s.id), callId: call.id } : null;
      });
      if (t.calls.some((c) => c.segments.some((s) => s.category === 'history'))) return hits;
      const groups = repeated((t.memory?.history ?? []).filter((h) => h.included && norm(h.text ?? '').length >= 20), (h) => `${h.role}|${norm(h.text!)}`);
      return groups.length ? [{ evidence: `${groups.length} tin lịch sử bị lặp`, quote: clip(groups[0][0].text!) }] : [];
    },
  },
  PROMPT_009: {
    title: 'Đoạn kiến thức bị trùng', severity: 'warning', confidence: 'high', tab: 'knowledge',
    description: 'Nhiều đoạn kiến thức đưa vào prompt có cùng nội dung.',
    suggestion: 'Xoá tài liệu trùng hoặc khử trùng kết quả tìm.',
    run: (t) => {
      const fromSearch = t.retrieval.flatMap((r) => {
        const groups = repeated(r.chunks.filter((c) => c.included), (c) => c.content !== null ? norm(c.content) : c.chunkId ? `${c.source}|${c.chunkId}` : '');
        return groups.length ? [{ evidence: `${groups.length} đoạn kiến thức trùng (${groups[0].map((c) => c.source).join(', ')})`, quote: clip(groups[0][0].content ?? '') }] : [];
      });
      return fromSearch.length ? fromSearch : perCall(t, (call) => {
        const groups = repeated(sent(call.segments, ['rag']), (s) => norm(s.content!));
        return groups.length ? { evidence: `${groups.length} đoạn kiến thức trùng trong prompt`, quote: clip(groups[0][0].content!), segments: groups.flat().map((s) => s.id), callId: call.id } : null;
      });
    },
  },
  PROMPT_010: {
    title: 'Đã tìm tài liệu nhưng không có ngữ cảnh', severity: 'warning', confidence: 'high', tab: 'knowledge', chatPage: 'chat-hub:documents',
    description: 'Bước tìm kiến thức đã chạy nhưng không đoạn nào được đưa vào prompt; model trả lời không có tài liệu.',
    suggestion: 'Bổ sung tài liệu cho chủ đề này hoặc xem lại ngưỡng lọc đoạn yếu.',
    run: (t) => t.retrieval.filter((r) => !r.error && !r.chunks.some((c) => c.included))
      .map((r) => ({ evidence: `${r.method}: ${r.chunks.length} đoạn tìm thấy, 0 đoạn được dùng`, quote: r.searchQuery ?? undefined })),
  },
  PROMPT_011: {
    title: 'Kiến thức tìm được nhưng không dùng', severity: 'warning', confidence: 'medium', tab: 'knowledge',
    description: 'Có đoạn kiến thức đã truy xuất nhưng không nằm trong prompt gửi đi.',
    suggestion: 'Kiểm tra giới hạn số đoạn và bước ghép đoạn vào prompt.',
    run: (t) => {
      const segments = t.calls.flatMap((c) => sent(c.segments));
      if (!segments.length) return [];
      const prompt = norm(segments.map((s) => s.content).join('\n'));
      return t.retrieval.flatMap((r) => r.chunks).flatMap((c): Hit[] => {
        if (!c.included) return c.strong ? [{ evidence: `Đoạn mạnh hạng ${c.rank} (${c.source}) bị loại: ${c.exclusionReason ?? 'không rõ lý do'}`, severity: 'info' }] : [];
        const head = norm(c.content ?? '').slice(0, 60);
        return head.length >= 20 && !prompt.includes(head)
          ? [{ evidence: `Đoạn hạng ${c.rank} (${c.source}) ghi là đã dùng nhưng không thấy trong prompt`, quote: clip(c.content!) }] : [];
      });
    },
  },
  PROMPT_012: {
    title: 'Chỉ dẫn quan trọng bị cắt', severity: 'error', confidence: 'high', tab: 'prompt',
    description: 'Phần chỉ dẫn hoặc hồ sơ bị cắt ngắn hay bị loại trước khi gửi.',
    suggestion: 'Rút gọn chỉ dẫn hoặc đưa ý quan trọng lên đầu.',
    run: (t) => perCall(t, (call) => call.segments.filter((s) => INSTRUCTION.includes(s.category)
      && (s.truncated || (!s.included && !CUSTOM.includes(s.category) && s.originalLength > 0 && s.exclusionReason !== null)))
      .map((s) => ({ evidence: `${s.sourceType}: gốc ${s.originalLength} ký tự, gửi ${s.finalLength}`, segments: [s.id], callId: call.id }))),
  },
  PROMPT_013: {
    title: 'Ngữ cảnh vượt ngân sách token', severity: 'warning', confidence: 'high', tab: 'tokens',
    description: 'Số token đầu vào của một lần gọi lớn hơn ngưỡng đặt trong cài đặt.',
    suggestion: 'Bớt lịch sử, đoạn kiến thức hoặc rút gọn chỉ dẫn.',
    run: (t) => t.tokenBudget > 0 ? perCall(t, (call) => call.inputTokens !== null && call.inputTokens > t.tokenBudget
      ? { evidence: `${call.inputTokens} token đầu vào (${call.usageSource === 'provider' ? 'số của nhà cung cấp' : 'ước lượng'}), ngưỡng ${t.tokenBudget}`, callId: call.id, confidence: call.usageSource === 'provider' ? 'high' : 'medium' }
      : null) : [],
  },
  PROMPT_014: {
    title: 'Công cụ chạy không thành công', severity: 'error', confidence: 'high', tab: 'tools',
    description: 'Công cụ model yêu cầu bị từ chối hoặc chạy lỗi.',
    suggestion: 'Xem tham số, kết quả kiểm tra và lỗi ở tab Công cụ.',
    run: (t) => t.tools.filter((x) => x.status === 'failed' || x.status === 'rejected').map((x) => ({
      evidence: `${x.name}: ${x.status === 'failed' ? 'chạy lỗi' : 'bị từ chối'}`, quote: x.error ?? x.validation ?? undefined, callId: x.parentCallId,
      severity: x.status === 'failed' ? 'error' : 'warning',
    })),
  },
  PROMPT_015: {
    title: 'Có gọi lại hoặc chuyển phương án dự phòng', severity: 'warning', confidence: 'high', tab: 'overview',
    description: 'Lần gọi model phải thử lại, đổi model hoặc dùng câu trả lời dự phòng.',
    suggestion: 'Xem lỗi của lần gọi đầu; kiểm tra khoá, hạn mức, model và thời gian chờ.',
    run: (t) => {
      const retries = t.calls.filter((c) => c.attemptNumber > 1);
      const hits: Hit[] = [...new Set(retries.map((c) => c.purpose))].map((purpose) => {
        const last = retries.filter((c) => c.purpose === purpose).at(-1)!;
        const failedBefore = t.calls.find((c) => c.purpose === purpose && c.status === 'error');
        return { evidence: `${purpose}: ${last.attemptNumber} lần gọi, lần cuối ${last.status === 'ok' ? 'thành công' : 'vẫn lỗi'}`, quote: failedBefore?.error ?? undefined, callId: last.id, severity: last.status === 'ok' ? 'warning' : 'error' };
      });
      if (t.outcome === 'fallback_reply') hits.push({ evidence: 'Khách nhận câu trả lời dự phòng, không phải câu của model' });
      return hits;
    },
  },
  PROMPT_016: {
    title: 'Thiếu prompt đã cấu hình', severity: 'error', confidence: 'medium', tab: 'prompt', chatPage: 'chat-hub:reply-settings',
    description: 'Prompt đã cấu hình đáng lẽ phải có nhưng không nằm trong nội dung gửi đi.',
    suggestion: 'Kiểm tra bước dựng prompt có đọc đúng cấu hình không.',
    run: (t) => {
      const dropped = perCall(t, (call) => call.segments.filter((s) => CUSTOM.includes(s.category) && !s.included && !s.truncated && s.originalLength > 0)
        .map((s) => ({ evidence: `${s.sourceType} có ${s.originalLength} ký tự nhưng không được gửi: ${s.exclusionReason ?? 'không rõ lý do'}`, segments: [s.id], callId: call.id })));
      const segments = t.calls.flatMap((c) => c.segments);
      const absent = t.promptVersionId && segments.length && !segments.some((s) => CUSTOM.includes(s.category) || s.promptVersionId);
      return absent ? [...dropped, { evidence: 'Trace có phiên bản prompt đang dùng nhưng không đoạn nào đến từ prompt đó' }] : dropped;
    },
  },
  PROMPT_017: {
    title: 'Lấy dữ liệu ngoài thất bại', severity: 'error', confidence: 'high', tab: 'external',
    description: 'Nguồn dữ liệu ngoài không trả được dữ liệu; model có thể trả lời thiếu hoặc đoán.',
    suggestion: 'Kiểm tra kết nối, quyền và thời gian chờ của nguồn dữ liệu.',
    run: (t) => t.external.filter((e) => e.status !== 'ok' && e.status !== 'empty').map((e) => ({
      evidence: `${e.source} / ${e.operation}: ${e.status}`, quote: e.error ?? undefined,
      severity: e.status === 'timeout' || e.status === 'error' ? 'error' : 'warning',
    })),
  },
  PROMPT_018: {
    title: 'Dữ liệu đệm đã cũ', severity: 'warning', confidence: 'high', tab: 'external',
    description: 'Dữ liệu lấy từ bản đệm/đồng bộ cũ hơn ngưỡng cho phép trong cài đặt.',
    suggestion: 'Đồng bộ lại nguồn dữ liệu hoặc nới ngưỡng.',
    run: (t) => t.externalStaleMinutes > 0 ? t.external.flatMap((e) => {
      if (e.mode === 'live' || e.lastSyncedAt === null) return [];
      const age = Math.floor((e.at - e.lastSyncedAt) / 60_000);
      return age > t.externalStaleMinutes ? [{ evidence: `${e.source}: đồng bộ cách đây ${age} phút, ngưỡng ${t.externalStaleMinutes}` }] : [];
    }) : [],
  },
  PROMPT_019: {
    title: 'Phiên bản prompt không nhất quán', severity: 'warning', confidence: 'high', tab: 'prompt',
    description: 'Trong cùng một lượt, prompt đến từ nhiều phiên bản khác nhau.',
    suggestion: 'Đọc phiên bản một lần ở đầu lượt và dùng cho mọi lần gọi.',
    run: (t) => {
      const versioned = t.calls.flatMap((c) => c.segments).filter((s) => s.promptVersionId);
      const mixed: Hit[] = repeated(versioned, (s) => s.sourceType).filter((g) => new Set(g.map((s) => s.promptVersionId)).size > 1)
        .map((g) => ({ evidence: `${g[0].sourceType} dùng ${new Set(g.map((s) => s.promptVersionId)).size} phiên bản`, segments: g.map((s) => s.id) }));
      if (!mixed.length && t.promptVersionId && versioned.length && !versioned.some((s) => s.promptVersionId === t.promptVersionId)) {
        mixed.push({ evidence: 'Phiên bản trong prompt khác phiên bản ghi nhận đầu lượt', segments: versioned.map((s) => s.id) });
      }
      return mixed;
    },
  },
  PROMPT_020: {
    title: 'Có thể xung đột chỉ dẫn (Potential Conflict)', severity: 'warning', confidence: 'medium', tab: 'prompt',
    description: 'Potential Conflict: suy đoán bằng từ khoá, chưa chắc là xung đột thật. Hãy đọc hai câu được trích.',
    suggestion: 'Gộp hai chỉ dẫn thành một hoặc nêu rõ trường hợp áp dụng.',
    run: (t) => perCall(t, conflicts),
  },
  PROMPT_021: {
    title: 'Định nghĩa công cụ tốn quá nhiều token', severity: 'info', confidence: 'medium', tab: 'tokens',
    description: 'Phần mô tả công cụ chiếm tỷ trọng lớn trong đầu vào.',
    suggestion: 'Rút gọn mô tả, chỉ gửi công cụ cần cho lượt này.',
    run: (t) => perCall(t, (call) => {
      const tools = sent(call.segments, ['tool_definition']);
      const tokens = tools.reduce((n, s) => n + (s.tokenCount ?? 0), 0);
      const big = tokens > TOOL_TOKENS_MAX || (tokens > TOOL_TOKENS_MAX / 2 && call.inputTokens !== null && tokens > call.inputTokens * TOOL_TOKENS_SHARE);
      return big ? { evidence: `${tokens} token định nghĩa công cụ trên ${call.inputTokens ?? '?'} token đầu vào`, segments: tools.map((s) => s.id), callId: call.id } : null;
    }),
  },
  PROMPT_022: {
    title: 'Vai trò tin nhắn bất thường', severity: 'warning', confidence: 'high', tab: 'messages',
    description: 'Một đoạn mang vai trò không hợp lệ hoặc không khớp với loại nội dung.',
    suggestion: 'Kiểm tra bước gán role khi dựng messages.',
    run: (t) => perCall(t, (call) => sent(call.segments).filter((s) => s.role && (
      !['system', 'developer', 'user', 'assistant', 'tool', 'function', 'model'].includes(s.role)
      || (s.category === 'user_message' && s.role !== 'user')
      || ((s.category === 'system' || s.category === 'developer') && (s.role === 'assistant' || s.role === 'model'))
    )).map((s) => ({ evidence: `${s.category} có role "${s.role!.slice(0, 40)}"`, segments: [s.id], callId: call.id }))),
  },
  PROMPT_023: {
    title: 'Ghép ngữ cảnh thất bại', severity: 'error', confidence: 'high', tab: 'overview',
    description: 'Một bước chuẩn bị ngữ cảnh bị lỗi nên prompt có thể thiếu dữ liệu, hoặc chưa gọi được model.',
    suggestion: 'Xem bước lỗi ở dòng thời gian và nhật ký hệ thống.',
    run: (t) => {
      const hits: Hit[] = [
        ...t.retrieval.filter((r) => r.error).map((r) => ({ evidence: `Tìm kiến thức (${r.method}) lỗi`, quote: r.error! })),
        ...t.timeline.filter((s) => s.status === 'error' && !/provider|model|call|send|save|post/i.test(s.name)).map((s) => ({ evidence: `Bước "${s.name}" lỗi` })),
      ];
      if (!hits.length && t.status === 'failed' && !t.calls.length) hits.push({ evidence: 'Lượt xử lý lỗi trước khi gọi model' });
      return hits;
    },
  },
  PROMPT_024: {
    title: 'Đoạn prompt không rõ nguồn', severity: 'info', confidence: 'high', tab: 'prompt',
    description: 'Có nội dung gửi đi không xác định được lấy từ đâu.',
    suggestion: 'Gắn category và sourceType tại nơi dựng prompt.',
    run: (t) => {
      const hits = perCall(t, (call) => {
        const unknown = call.segments.filter((s) => s.included && (s.category === 'unknown' || !s.sourceType.trim()));
        return unknown.length ? { evidence: `${unknown.length} đoạn không rõ nguồn`, segments: unknown.map((s) => s.id), callId: call.id } : null;
      });
      const chunks = t.retrieval.flatMap((r) => r.chunks).filter((c) => c.included && !c.source.trim()).length;
      return chunks ? [...hits, { evidence: `${chunks} đoạn kiến thức không rõ tài liệu` }] : hits;
    },
  },
};

export function diagnose(input: DiagnosisInput, includeQuotes: boolean): Diagnostic[] {
  return Object.entries(RULES).flatMap(([ruleId, rule]) => {
    let hits: Hit[];
    try { hits = rule.run(input); } catch { return []; }
    // Lần gọi lại cho cùng kết quả chỉ báo một lần.
    const unique = new Map(hits.map((hit) => [`${hit.evidence}|${hit.quote}`, hit]));
    return [...unique.values()].map((hit): Diagnostic => ({
      id: id('diag'), ruleId, title: rule.title, description: rule.description, suggestion: rule.suggestion,
      severity: hit.severity ?? rule.severity, confidence: hit.confidence ?? rule.confidence,
      evidence: includeQuotes && hit.quote ? `${hit.evidence}\n“${hit.quote.slice(0, 300)}”` : hit.evidence,
      relatedSegmentIds: hit.segments ?? [], callId: hit.callId ?? null,
      target: { tab: rule.tab, ...(rule.chatPage && input.botId === 'chat-hub' ? { path: dashboardPath(rule.chatPage) } : {}) },
    }));
  });
}
