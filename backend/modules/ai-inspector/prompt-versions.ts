// Scope và phiên bản prompt. Bản đã publish không bao giờ sửa; publish/khôi phục ghi qua module sở hữu.
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { PromptScope, PromptVersion } from '../../../shared/ai-inspector.js';
import { fingerprint, insertVersion, promptOwner, promptOwners, syncScope, type PromptOwner } from '../../infrastructure/ai-trace/index.js';
import { query } from '../../infrastructure/db.js';

export function requireOwner(scope: string): PromptOwner {
  const owner = promptOwner(scope);
  if (!owner) throw new NotFoundException('Không có prompt này hoặc module sở hữu chưa chạy');
  return owner;
}

const version = (row: Record<string, any>): PromptVersion => ({
  id: row.id, scope: row.scope, version: Number(row.version), content: row.content, changeSummary: row.change_summary, status: row.status,
  parentVersionId: row.parent_version_id, createdAt: Number(row.created_at), createdBy: row.created_by,
  publishedAt: row.published_at === null ? null : Number(row.published_at), fingerprint: row.fingerprint,
});

export async function listScopes(): Promise<PromptScope[]> {
  return Promise.all(promptOwners().map(async (owner) => {
    const currentVersionId = await syncScope(owner);
    const liveContent = owner.read();
    return {
      id: owner.id, label: owner.label, botId: owner.botId, description: owner.description, liveContent,
      liveFingerprint: fingerprint(liveContent), currentVersionId, previewable: true, maxLength: owner.maxLength,
    };
  }));
}

export async function listVersions(scope: string): Promise<PromptVersion[]> {
  await syncScope(requireOwner(scope));
  return (await query('SELECT * FROM ai_prompt_versions WHERE scope = $1 ORDER BY version DESC LIMIT 200', [scope])).rows.map(version);
}

export async function getVersion(versionId: string): Promise<PromptVersion> {
  const row = (await query('SELECT * FROM ai_prompt_versions WHERE id = $1', [versionId])).rows[0];
  if (!row) throw new NotFoundException('Không tìm thấy phiên bản');
  return version(row);
}

function checkLength(owner: PromptOwner, content: string) {
  if (content.length > owner.maxLength) throw new BadRequestException(`Nội dung dài quá ${owner.maxLength} ký tự`);
}

export async function createDraft(scope: string, input: { content: string; changeSummary: string; parentVersionId?: string | null }) {
  const owner = requireOwner(scope);
  checkLength(owner, input.content);
  const current = await syncScope(owner);
  return getVersion(await insertVersion({
    scope, content: input.content, changeSummary: input.changeSummary, status: 'draft', parentVersionId: input.parentVersionId ?? current, createdBy: 'máy này',
  }));
}

async function requireDraft(versionId: string) {
  const found = await getVersion(versionId);
  if (found.status !== 'draft') throw new ConflictException('Phiên bản đã publish không sửa hay xoá được');
  return found;
}

// Nháp đang phát hành: không cho sửa/xoá xen vào. Giữ trong bộ nhớ để app tắt giữa chừng thì nó vẫn là nháp.
const publishing = new Set<string>();
function assertNotPublishing(versionId: string) {
  if (publishing.has(versionId)) throw new ConflictException('Phiên bản này đang được phát hành');
}

export async function updateDraft(versionId: string, input: { content: string; changeSummary: string; expectedFingerprint: string }) {
  const draft = await requireDraft(versionId);
  checkLength(requireOwner(draft.scope), input.content);
  assertNotPublishing(versionId);
  const changed = await query("UPDATE ai_prompt_versions SET content = $1, change_summary = $2, fingerprint = $3 WHERE id = $4 AND fingerprint = $5 AND status = 'draft'",
    [input.content, input.changeSummary, fingerprint(input.content), versionId, input.expectedFingerprint]);
  if (!changed.rowCount) throw new ConflictException('Bản nháp đã được sửa ở nơi khác. Tải lại rồi sửa tiếp.');
  return getVersion(versionId);
}

export async function deleteDraft(versionId: string) {
  await requireDraft(versionId);
  assertNotPublishing(versionId);
  await query("DELETE FROM ai_prompt_versions WHERE id = $1 AND status = 'draft'", [versionId]);
}

/** Ghi vào cấu hình thật. Kiểm và ghi không có `await` ở giữa nên không chen được. Ghi lỗi thì không tạo bản published. */
async function writeLive(owner: PromptOwner, content: string, expectedLiveFingerprint: string) {
  if (fingerprint(owner.read()) !== expectedLiveFingerprint) throw new ConflictException('Cấu hình đang chạy đã đổi. Tải lại rồi thử lại.');
  await owner.write(content);
  return owner.read();
}

export async function publish(versionId: string, expectedLiveFingerprint: string, expectedDraftFingerprint: string) {
  const draft = await requireDraft(versionId);
  const owner = requireOwner(draft.scope);
  await syncScope(owner);
  assertNotPublishing(versionId);
  publishing.add(versionId);   // từ đây không ai sửa được nữa
  try {
    const seen = await getVersion(versionId);
    if (seen.status !== 'draft' || seen.fingerprint !== expectedDraftFingerprint) throw new ConflictException('Bản nháp đã được sửa ở nơi khác. Tải lại rồi xem lại trước khi phát hành.');
    const live = await writeLive(owner, seen.content, expectedLiveFingerprint);
    await query("UPDATE ai_prompt_versions SET status = 'published', published_at = $1, content = $2, fingerprint = $3 WHERE id = $4",
      [Date.now(), live, fingerprint(live), versionId]);
  } finally {
    publishing.delete(versionId);
  }
  return getVersion(versionId);
}

/** Rollback: tạo bản published mới từ bản cũ, không xoá lịch sử. */
export async function restore(versionId: string, expectedLiveFingerprint: string) {
  const old = await getVersion(versionId);
  if (old.status !== 'published') throw new ConflictException('Chỉ khôi phục được phiên bản đã publish');
  const owner = requireOwner(old.scope);
  await syncScope(owner);
  const live = await writeLive(owner, old.content, expectedLiveFingerprint);
  return getVersion(await insertVersion({
    scope: old.scope, content: live, changeSummary: `Khôi phục từ phiên bản ${old.version}`, status: 'published', parentVersionId: old.id, createdBy: 'máy này',
  }));
}
