// Nháp đang soạn không được ghi đè ảnh máy chủ vừa thêm sau khi nháp được ghi.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { mediaKey, freshDraft } = await import('../frontend/src/features/planner/composer/draft.ts');
const img = (url: string) => ({ name: url, type: 'image/png', dataUrl: '', url });

test('mỗi lĩnh vực giữ bài đang soạn riêng; mặc định giữ khoá cũ', async () => {
  const { draftKey, readDraft, writeDraft, clearDraft } = await import('../frontend/src/features/planner/composer/draft.ts');
  const { setFieldId } = await import('../frontend/src/shared/lib/field.ts');
  const travel = draftKey('new');
  assert.equal(travel, 'composer-draft:new');
  writeDraft(travel, { content: 'du lịch' } as never);
  setFieldId('field_2');
  const fashion = draftKey('new');
  assert.equal(readDraft(fashion), undefined);
  writeDraft(fashion, { content: 'thời trang' } as never);
  setFieldId('default');
  // Khoá chốt lúc mở form: đăng xong muộn sau khi đổi lĩnh vực không xoá nhầm nháp kia.
  clearDraft(fashion);
  assert.equal(readDraft(travel)?.content, 'du lịch');
});

test('máy chủ đổi ảnh sau khi ghi nháp: giữ chữ, bỏ tệp và loại bài trong nháp', () => {
  const draft = { content: 'sửa dở', media: [], format: 'status', base: mediaKey([]) };
  const got = freshDraft(draft as never, [img('/m/a.png')] as never)!;
  assert.deepEqual([got.content, got.media, got.format], ['sửa dở', undefined, undefined]);
});

test('máy chủ không đổi: nháp giữ nguyên, kể cả khi người dùng đã gỡ ảnh', () => {
  const draft = { content: 'x', media: [], format: 'status', base: mediaKey([img('/m/a.png')] as never) };
  assert.equal(freshDraft(draft as never, [img('/m/a.png')] as never), draft);
  assert.equal(freshDraft(draft as never, undefined), draft);
  assert.equal(freshDraft(undefined, []), undefined);
});

test('sửa bài cũ: đổi màu nền, giờ đăng, nơi đăng hay chủ đề đều tính là đang soạn dở', async () => {
  const { postRequest, unsavedDraft } = await import('../frontend/src/features/planner/composer/post-request.ts');
  const target = { accountId: 'a', type: 'group', targetId: '1', targetName: 'G' };
  const form = { scope: 'group', format: 'background', aiRewrite: false, link: '', background: 1, content: 'x', media: [], postUrl: '',
    firstCommentText: '', firstCommentDelay: '60', targets: [target], category: '', evergreen: false, at: '2026-12-30T08:00' } as never as Parameters<typeof postRequest>[0];
  const saved = { ...postRequest(form, 'draft'), status: 'scheduled' };
  assert.equal(unsavedDraft(saved, form), false);
  for (const patch of [{ background: 2 }, { at: '2026-12-30T09:00' }, { at: '' }, { targets: [] }, { category: 'Review' }, { evergreen: true }, { content: 'y' }]) {
    assert.equal(unsavedDraft(saved, { ...form, ...patch } as never), true, JSON.stringify(patch));
  }
  assert.equal(unsavedDraft(saved, { ...form, at: 'đang gõ' }), true);
});

test('bài đã lưu chỉ có một nháp, dù đang chọn lĩnh vực nào', async () => {
  const { draftKey } = await import('../frontend/src/features/planner/composer/draft.ts');
  const { setFieldId } = await import('../frontend/src/shared/lib/field.ts');
  setFieldId('field_2');
  try { assert.equal(draftKey('post_1'), 'composer-draft:post_1'); }
  finally { setFieldId('default'); }
});
