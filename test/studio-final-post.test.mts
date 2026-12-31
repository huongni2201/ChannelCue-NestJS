import assert from 'node:assert/strict';
import { test } from 'node:test';

const { DEFAULT_FINAL_POST, ensureFinalPost, writeCaption } = await import('../frontend/src/features/video-studio/create/final-post.ts');
const { restoreDraft, serializeDraft } = await import('../frontend/src/features/video-studio/draft-storage.ts');

const P = 'a'.repeat(32);
const base = (over: object = {}) => ({
  projectId: P, topic: 'Cà phê phin', targetAudience: 'dân văn phòng', painPoints: '', contentAngle: '', scriptHook: 'Dậy chưa?', scriptBody: 'Pha 3 phút', scriptCta: 'Mua ngay', scenes: [],
  finalEdit: { jobId: 'b'.repeat(32), fileName: 'final-1.mp4', status: 'ready', clips: ['v.mp4'] }, ...over,
});

function fakes(over: object = {}, remote: { post?: object | null; write?: () => Promise<{ text: string }> } = {}) {
  let draft = base(over) as any;
  const calls: [string, any][] = [];
  const deps = {
    latest: () => draft,
    patchDraft: (p: object) => { draft = { ...draft, ...p }; },
    write: async (body: any) => { calls.push(['write', body]); return remote.write ? remote.write() : { text: 'Caption AI' }; },
    readPost: async () => { calls.push(['read', null]); return remote.post ?? null; },
    uploadVideo: async (name: string) => { calls.push(['upload', name]); return { url: '/media/post-up1.mp4', type: 'video/mp4' }; },
    createPost: async (body: any) => { calls.push(['create', body]); return { id: 'p1' }; },
    updateCaption: async (id: string, content: string) => { calls.push(['update', { id, content }]); },
  };
  return { deps: deps as never, calls, names: () => calls.map(([n]) => n), draft: () => draft, set: (p: object) => { draft = { ...draft, ...p }; } };
}

test('viết caption: gửi chủ đề, khách hàng, kịch bản và kênh; kết quả vào bản nháp', async () => {
  const f = fakes();
  await writeCaption(f.deps);
  const body = f.calls[0][1];
  assert.equal(body.topic, 'Cà phê phin');
  assert.match(body.extra, /dân văn phòng[\s\S]*Dậy chưa\?[\s\S]*Pha 3 phút[\s\S]*Mua ngay/);
  assert.deepEqual([body.contentType, body.channels], ['video', ['tiktok', 'facebook']]);
  assert.equal(f.draft().finalPost.caption, 'Caption AI');
});

test('viết caption: đổi dự án trong lúc AI viết thì bỏ kết quả', async () => {
  const f = fakes({}, { write: async () => { f.set({ projectId: 'c'.repeat(32) }); return { text: 'muộn' }; } });
  await assert.rejects(writeCaption(f.deps), /Dự án đã đổi/);
  assert.equal(f.draft().finalPost, undefined);
});

test('hai lần bấm cùng lúc chỉ tạo một bài kèm video', async () => {
  const f = fakes({ finalPost: { ...DEFAULT_FINAL_POST, caption: 'Hay' } });
  assert.deepEqual(await Promise.all([ensureFinalPost(f.deps), ensureFinalPost(f.deps)]), ['p1', 'p1']);
  assert.deepEqual(f.names(), ['upload', 'create']);
  assert.deepEqual(f.calls[1][1], { content: 'Hay', contentType: 'video', channels: ['tiktok', 'facebook'], media: [{ name: 'final-1.mp4', url: '/media/post-up1.mp4', type: 'video/mp4' }] });
});

test('chưa có caption vẫn lấy được mã QR: bài tạm dùng chủ đề', async () => {
  const f = fakes();
  await ensureFinalPost(f.deps);
  assert.equal(f.calls[1][1].content, 'Cà phê phin');
});

test('bài đã có: dùng lại, chỉ cập nhật khi caption ở Bước 5 đổi và bài còn chờ duyệt', async () => {
  const made = { ...DEFAULT_FINAL_POST, caption: 'A', postId: 'p1', fileName: 'final-1.mp4', sentCaption: 'A' };
  let f = fakes({ finalPost: made }, { post: { status: 'review' } });
  assert.equal(await ensureFinalPost(f.deps), 'p1');
  assert.deepEqual(f.names(), ['read']);
  f = fakes({ finalPost: { ...made, caption: 'B' } }, { post: { status: 'review' } });
  await ensureFinalPost(f.deps);
  assert.deepEqual(f.calls.at(-1), ['update', { id: 'p1', content: 'B' }]);
  f = fakes({ finalPost: { ...made, caption: 'B' } }, { post: { status: 'scheduled' } });
  await ensureFinalPost(f.deps);
  assert.deepEqual(f.names(), ['read']);
});

test('bài đã xoá, bị bỏ qua hoặc video đã dựng lại thì tạo bài mới', async () => {
  const made = { ...DEFAULT_FINAL_POST, caption: 'A', postId: 'cũ', fileName: 'final-1.mp4', sentCaption: 'A' };
  for (const [finalPost, post] of [[made, null], [made, { status: 'draft', rejected: true }], [{ ...made, fileName: 'final-0.mp4' }, { status: 'review' }]] as const) {
    const f = fakes({ finalPost }, { post });
    assert.equal(await ensureFinalPost(f.deps), 'p1');
    assert.equal(f.names().at(-1), 'create');
  }
});

test('tải lại trang giữ caption và bài đã tạo; dữ liệu hỏng thì bỏ', () => {
  const fresh = { ...base(), projectId: 'f'.repeat(32), finalEdit: undefined, storyboardSheets: [], linkDraft: {} } as never;
  const finalPost = { caption: 'Hay', channels: ['tiktok'], postId: 'p1', fileName: 'final-1.mp4', sentCaption: 'Hay' };
  const load = (value: unknown) => (restoreDraft(serializeDraft({ ...(fresh as object), projectId: P, finalPost: value } as never), fresh) as any).finalPost;
  assert.deepEqual(load(finalPost), finalPost);
  assert.equal(load({ caption: 1, channels: ['tiktok'] }), undefined);
  assert.equal(load({ caption: 'x', channels: ['lạ'] }), undefined);
});

test('đổi lĩnh vực lúc đang tải video lên thì không tạo bài ở lĩnh vực kia', async () => {
  const { setFieldId } = await import('../frontend/src/shared/lib/field.ts');
  const f = fakes();
  const deps = f.deps as { uploadVideo: (name: string) => Promise<object> };
  const upload = deps.uploadVideo;
  deps.uploadVideo = async (name) => { setFieldId('field_2'); return upload(name); };
  try {
    await assert.rejects(ensureFinalPost(f.deps), /đổi lĩnh vực/);
    assert.deepEqual(f.names(), ['upload']);
  } finally { setFieldId('default'); }
});
