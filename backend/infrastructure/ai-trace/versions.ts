// Prompt sửa được: module sở hữu đăng ký cách đọc/ghi/xem trước; ở đây chỉ giữ sổ đăng ký và lịch sử phiên bản.
import { createHash } from 'node:crypto';
import type { PlaygroundDraft } from '../../../shared/ai-inspector.js';
import { query, tx } from '../db.js';
import { id } from '../util.js';
import { warnInspector } from './settings.js';
import type { SegmentInput, TraceBuffer } from './types.js';

export interface PromptPreview {
  /** Đúng thứ sẽ đưa cho nhà cung cấp, dựng bằng hàm của production. */
  request: unknown;
  segments: SegmentInput[];
  notes: string[];
  provider: string;
  model: string;
}

export interface PromptRun extends PromptPreview {
  response: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface PromptOwner {
  id: string;
  label: string;
  botId: string;
  description: string;
  maxLength: number;
  /** sourceType của đoạn prompt mang nội dung này, để gắn phiên bản vào trace. */
  sourceType: string;
  read(): string;
  write(content: string): void | Promise<void>;
  /** Giá trị cấu hình hiện tại cho một bản nháp Playground mới. */
  defaults(): Partial<PlaygroundDraft>;
  /** Không gọi AI, không ghi gì. */
  preview(draft: Partial<PlaygroundDraft>): Promise<PromptPreview>;
  /** Gọi model thật qua đúng transport, không gửi tin và không ghi dữ liệu nghiệp vụ. */
  live?(draft: Partial<PlaygroundDraft>): Promise<PromptRun>;
}

const owners = new Map<string, PromptOwner>();

export function registerPromptOwner(owner: PromptOwner) {
  owners.set(owner.id, owner);
  return () => { if (owners.get(owner.id) === owner) owners.delete(owner.id); };
}
export const promptOwners = () => [...owners.values()];
export const promptOwner = (scope: string) => owners.get(scope);

export const fingerprint = (content: string) => createHash('sha256').update(content).digest('hex');

const latestPublished = async (scope: string) => (await query<{ id: string; fingerprint: string }>(
  "SELECT id, fingerprint FROM ai_prompt_versions WHERE scope = $1 AND status = 'published' ORDER BY published_at DESC, version DESC LIMIT 1", [scope])).rows[0];

export async function insertVersion(row: {
  scope: string; content: string; changeSummary: string; status: 'draft' | 'published'; parentVersionId: string | null; createdBy: string;
}) {
  return tx(async (client) => {
    const next = (await client.query<{ n: number }>('SELECT coalesce(max(version), 0) + 1 AS n FROM ai_prompt_versions WHERE scope = $1', [row.scope])).rows[0].n;
    const versionId = id('pv');
    const now = Date.now();
    await client.query(`INSERT INTO ai_prompt_versions(id, scope, version, content, change_summary, status, parent_version_id, created_at, created_by, published_at, fingerprint)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [versionId, row.scope, next, row.content, row.changeSummary, row.status, row.parentVersionId, now, row.createdBy, row.status === 'published' ? now : null, fingerprint(row.content)]);
    return versionId;
  });
}

/** Cấu hình đổi ngoài Inspector (trang cấu hình, bot cũ) thì ghi thêm một bản published. Trả id bản đang chạy. */
export async function syncScope(owner: PromptOwner): Promise<string> {
  return tx(async () => {
    const content = owner.read();
    const latest = await latestPublished(owner.id);
    if (latest?.fingerprint === fingerprint(content)) return latest.id;
    return insertVersion({ scope: owner.id, content, changeSummary: latest ? 'Sửa từ trang cấu hình' : 'Bản đang chạy khi bắt đầu lưu phiên bản', status: 'published', parentVersionId: latest?.id ?? null, createdBy: 'cấu hình' });
  });
}

/** Gắn phiên bản theo đúng chữ đã gửi (chạy trước khi làm sạch). Không tìm ra thì để trống. */
export async function attachPromptVersions(buffer: TraceBuffer) {
  try {
    for (const call of buffer.calls) {
      for (const segment of call.segments) {
        const { promptFingerprint, ...metadata } = segment.metadata as Record<string, unknown>;
        segment.metadata = metadata;
        const owner = [...owners.values()].find((o) => o.sourceType === segment.sourceType);
        if (!owner || !segment.included) continue;
        const wanted = typeof promptFingerprint === 'string' ? promptFingerprint : fingerprint(segment.content ?? '');
        if (wanted === fingerprint(owner.read())) await syncScope(owner);
        const found = (await query<{ id: string }>(
          "SELECT id FROM ai_prompt_versions WHERE scope = $1 AND status = 'published' AND fingerprint = $2 ORDER BY version DESC LIMIT 1", [owner.id, wanted])).rows[0];
        if (!found) continue;
        segment.promptVersionId = found.id;
        buffer.meta = { ...buffer.meta, promptVersionId: buffer.meta.promptVersionId ?? found.id };
      }
    }
  } catch (error) {
    warnInspector('Không gắn được phiên bản prompt cho trace', error);
  }
}

export type { SegmentInput };
