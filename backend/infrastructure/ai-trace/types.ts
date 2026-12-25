// Kiểu đầu vào của API ghi nhận và bản ghi trong RAM của một trace (trước khi làm sạch và ghi đĩa).
import type {
  CaptureBoundary, CaptureLevel, ExternalDataRecord, MemoryRecord, ModelCallResponse, PromptSegment, RetrievalRecord,
  SegmentCategory, TimelineSpan, ToolRecord, TraceOutcome,
} from '../../../shared/ai-inspector.js';

export interface TraceMeta {
  botId: string;
  source: string;
  executionType: string;
  channel?: string | null;
  conversationId?: string | null;
  incomingMessageId?: number | null;
  promptVersionId?: string | null;
}

export interface SegmentInput {
  role?: string | null;
  category: SegmentCategory;
  sourceType: string;
  sourceReference?: string | null;
  content: string;
  /** false = có trong nguồn nhưng không được gửi (nêu exclusionReason). */
  included?: boolean;
  exclusionReason?: string | null;
  /** Ứng dụng đã cắt trước khi gửi. */
  truncated?: boolean;
  originalLength?: number;
  promptVersionId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface CallUsage {
  inputTokens?: number | null;
  outputTokens?: number | null;
  cachedTokens?: number | null;
  totalTokens?: number | null;
}

export interface CallOutcome {
  response?: unknown;
  parsed?: string | null;
  finishReason?: string | null;
  model?: string | null;
  /** Chỉ số do nhà cung cấp báo; bỏ trống thì Inspector tự ước lượng. */
  usage?: CallUsage | null;
  /** Lỗi không ném ra (ví dụ HTTP 4xx trả về như kết quả). */
  error?: string | null;
}

export interface CallSpec<T> {
  /** Dùng khi gọi ngoài withTrace. */
  botId?: string;
  source?: string;
  purpose: string;
  provider: string;
  model: string;
  captureBoundary: CaptureBoundary;
  request: () => unknown;
  parameters?: Record<string, unknown>;
  segments?: () => SegmentInput[];
  describe?: (result: T) => CallOutcome;
}

export type ToolInput = Partial<ToolRecord> & Pick<ToolRecord, 'name'>;

export interface CallBuffer {
  id: string;
  parentCallId: string | null;
  sequence: number;
  attemptNumber: number;
  purpose: string;
  provider: string;
  model: string;
  captureBoundary: CaptureBoundary;
  status: 'ok' | 'error';
  error: string | null;
  startedAt: number;
  completedAt: number | null;
  parameters: Record<string, unknown>;
  request: unknown;
  response: ModelCallResponse | null;
  usage: CallUsage | null;
  segments: PromptSegment[];
}

export interface TraceBuffer {
  id: string;
  correlationId: string;
  level: CaptureLevel;
  meta: TraceMeta;
  startedAt: number;
  completedAt: number | null;
  failed: boolean;
  errorSummary: string | null;
  outcome: TraceOutcome | null;
  outgoingMessageId: number | null;
  postProcessed: string | null;
  finalMessage: string | null;
  calls: CallBuffer[];
  timeline: TimelineSpan[];
  retrieval: RetrievalRecord[];
  external: ExternalDataRecord[];
  memory: MemoryRecord | null;
  tools: ToolRecord[];
  notes: string[];
  /** Số lần gọi model chưa xong; trace chỉ được lưu khi về 0. */
  pending: number;
  closed: boolean;
  /** Đã ghi hàng 'running'. */
  persisted: boolean;
}
