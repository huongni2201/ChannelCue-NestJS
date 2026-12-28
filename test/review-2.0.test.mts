import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { mock, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

// Hồi quy cho đợt rà soát 2.0.0: gửi trùng, đơn trùng, đăng sai/thiếu, bình luận sau khi xoá, phát hành nhầm bản.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { InboxController } = await import('../dist/backend/modules/chat-hub/http/controllers/inbox.controller.mjs');
const store = await import('../dist/backend/infrastructure/store.js');
const tasks = await import('../dist/backend/modules/social/queue/task-queue.js');
const posts = await import('../dist/backend/modules/social/social/posts.js');
const { runFirstComment, firstCommentTask } = await import('../dist/backend/modules/social/social/first-comment.js');
const { newPostLink } = await import('../dist/backend/modules/social/social/browser.js');
const { commentOfPost, watchedPostUrls } = await import('../dist/backend/modules/social/social/inbox.js');
const versions = await import('../dist/backend/modules/ai-inspector/prompt-versions.js');
const { ZaloPersonal } = await import('../dist/backend/modules/chat-hub/channels/zalo-personal.mjs');
const { registerPromptOwner } = await import('../dist/backend/infrastructure/ai-trace/index.js');
const { unsavedForRetry } = await import('../frontend/src/features/planner/composer/post-request.ts');

async function sender(send: () => Promise<void>) {
  const inbox = new Inbox(await openDatabase());
  await inbox.recordMessage('fb', 'p1:a', { role: 'customer', text: 'alo' });
  const controller = new InboxController({ inbox, recentSends: new Map(), channels: { get: () => ({ send }) } } as never);
  const post = (text = 'Dạ em đây') => new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ key: 'fb:p1:a', text }))]), { method: 'POST', headers: {}, url: '/api/inbox/send', socket: {} });
    let status = 0;
    const res = { writeHead: (code: number) => { status = code; }, end: (data: string) => resolve({ status, body: JSON.parse(data) }) };
    (controller.postApiInboxSend as never as (q: unknown, r: unknown) => Promise<void>).call(controller, req, res).catch(reject);
  });
  return { inbox, post };
}

test('gửi tay: kênh treo quá 8 giây thì lần bấm lại không gửi khách lần hai', withTestDb(async () => {
  const release = Promise.withResolvers<void>(), reached = Promise.withResolvers<void>();
  let sent = 0;
  const { post } = await sender(async () => { sent++; reached.resolve(); await release.promise; });
  const first = post();
  await reached.promise;
  const now = Date.now();
  const clock = mock.method(Date, 'now', () => now + 8_100);
  try { assert.equal((await post()).status, 409); } finally { clock.mock.restore(); }
  release.resolve();
  assert.equal((await first).status, 200);
  assert.deepEqual((await post()).body, { duplicate: true });
  assert.equal(sent, 1);
}));

test('gửi tay: chắc chắn chưa gửi thì bot không bị tắt, không rõ thì giữ tiếp quản', withTestDb(async () => {
  let failure: Error = new Error('Zalo chưa kết nối.');
  const { inbox, post } = await sender(async () => { throw failure; });
  assert.equal((await post()).status, 400);
  assert.equal(await inbox.isTakenOver('fb:p1:a'), false);

  failure = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  await post();
  assert.equal(await inbox.isTakenOver('fb:p1:a'), true);

  // Người khác đã tiếp quản từ trước: lỗi của lượt này không được trả cuộc về cho bot.
  failure = new Error('Zalo chưa kết nối.');
  await post('Dạ còn ạ');
  assert.equal(await inbox.isTakenOver('fb:p1:a'), true);
}));

test('CRM làm bù vẫn biết người gửi trong nhóm', withTestDb(async () => {
  const inbox = new Inbox(await openDatabase());
  const seen: unknown[] = [];
  inbox.afterRecord = async (_c, _id, message) => { seen.push(message.sender); if (seen.length === 1) throw new Error('CRM hỏng'); };
  await inbox.recordMessage('telegram', 'g1', { role: 'customer', text: 'Lan: chốt 3 áo', kind: 'group', sender: '42' });
  await inbox.retryCrm();
  await inbox.retryCrm();
  assert.deepEqual(seen, ['42', '42']);
}));

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: {} }];
  try { await fn(); } finally { await store.flushDb(); }
});
const URL_A = 'https://www.facebook.com/groups/9/posts/1';
const targetKey = 'a1:group:9';
const publishedPost = () => {
  const post = posts.createPost({ content: 'Bài A', targets: [{ accountId: 'a1', type: 'group', targetId: '9' }] });
  post.status = 'published';
  (post as any).results = { [targetKey]: { status: 'ok', url: URL_A } };
  return post;
};

test('đổi nội dung qua bước nháp thì lượt hẹn sau không mượn kết quả của bản cũ', withStore(async () => {
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const { id } = publishedPost();
  posts.updatePost(id, { content: 'Bài B', status: 'draft' });
  const b = posts.updatePost(id, { status: 'scheduled', scheduledAt: later }) as any;
  assert.equal(b.results, undefined);
  assert.equal(b.retryOnly, undefined);

  // Quay về đúng bản đã đăng thì lấy lại kết quả, không đăng trùng.
  posts.updatePost(id, { content: 'Bài nháp khác', status: 'draft' });
  const a = posts.updatePost(id, { content: 'Bài A', status: 'scheduled', scheduledAt: later }) as any;
  assert.equal(a.results[targetKey].url, URL_A);
  assert.equal(a.retryOnly, true);
}));

test('xoá bài thì bình luận đầu đang chờ không gọi kênh', withStore(async () => {
  const { id } = publishedPost();
  const payload = { postId: id, targetKey, accountId: 'a1', actAs: '', url: URL_A, text: 'link' };
  const task = await tasks.enqueue({ kind: 'post.first-comment', what: 'bình luận đầu', refOf: id, payload, notBefore: new Date(Date.now() + 60_000).toISOString() });
  posts.deletePost(id);
  await tasks.cancelByRef(id);
  assert.equal((await tasks.getTask(task.id))?.status, 'cancelled');
  await runFirstComment(payload, { comment: async () => assert.fail('không được gửi') } as never);
}));

test('xoá bài giữa lúc mở trình duyệt thì dừng trước khi gõ', withStore(async () => {
  const { id } = publishedPost();
  let typed = false;
  await runFirstComment({ postId: id, targetKey, accountId: 'a1', actAs: '', url: URL_A, text: 'link' }, {
    comment: async (_a: unknown, _u: string, o: { beforeSend?: () => void }) => { posts.deletePost(id); o.beforeSend!(); typed = true; },
  } as never);
  assert.equal(typed, false);
}));

test('bài ghim cũ đứng trên bài mới: chọn link mới, không phân biệt được thì bỏ', () => {
  const body = 'Khuyến mãi cuối tuần dành cho khách quen của shop';
  const at = (n: number) => ({ url: `https://www.facebook.com/shop/posts/${n}`, text: body });
  assert.equal(newPostLink([at(123)], [at(123), at(456)], body), at(456).url);
  assert.equal(newPostLink([at(123)], [at(124), at(456)], body), '');
});

test('bình luận của nhóm khác hoặc bài khác trong nhóm không được nhận', () => {
  const fb = 'https://www.facebook.com';
  assert.equal(commentOfPost(`${fb}/groups/2/posts/pfbidB/?comment_id=3`, `${fb}/groups/1/posts/pfbidA/`), false);
  assert.equal(commentOfPost(`${fb}/groups/1/posts/pfbidB/?comment_id=3`, `${fb}/groups/1/posts/pfbidA/`), false);
});

test('thử lại: đổi tư cách đăng nhóm mà chưa lưu thì phải lưu trước', () => {
  const target = { accountId: 'a1', type: 'group', targetId: '9' };
  const saved = { content: 'A', format: 'status', targets: [target], firstComment: null };
  assert.equal(unsavedForRetry(saved, { ...saved }), false);
  assert.equal(unsavedForRetry(saved, { ...saved, targets: [{ ...target, actAs: '201' }] }), true);
  assert.equal(unsavedForRetry(saved, { ...saved, content: 'B' }), true);
});

test('thử lại: chỉ đổi thời gian chờ bình luận đầu cũng phải lưu trước', () => {
  const saved = { content: 'A', format: 'status', firstComment: { text: 'link', delaySec: 30 } };
  assert.equal(unsavedForRetry(saved, { ...saved, firstComment: { text: 'link', delaySec: 120 } }), true);
  assert.equal(unsavedForRetry(saved, { ...saved, firstComment: { text: 'link', delaySec: 30 } }), false);
  // Bài cũ chưa lưu số giây: form hiện 60, không coi là đã đổi.
  assert.equal(unsavedForRetry({ ...saved, firstComment: { text: 'link' } }, { ...saved, firstComment: { text: 'link', delaySec: 60 } }), false);
});

test('phát hành: nháp đã đổi so với bản đã xem thì 409 và cấu hình giữ nguyên', withTestDb(async () => {
  let live = 'Xưng em.';
  const unbind = registerPromptOwner({ id: 'test.persona', label: 't', description: 't', maxLength: 100, read: () => live, write: async (v: string) => { live = v; } } as never);
  try {
    const seen = await versions.createDraft('test.persona', { content: 'Bản A', changeSummary: 'a' });
    await versions.updateDraft(seen.id, { content: 'Bản B', changeSummary: 'b', expectedFingerprint: seen.fingerprint });
    const liveFingerprint = (await versions.listVersions('test.persona')).find((v) => v.status === 'published')!.fingerprint;
    await assert.rejects(versions.publish(seen.id, liveFingerprint, seen.fingerprint), /sửa ở nơi khác/);
    assert.equal(live, 'Xưng em.');

    const latest = await versions.getVersion(seen.id);
    await assert.rejects(versions.publish(seen.id, '0'.repeat(64), latest.fingerprint), /đã đổi/);
    assert.equal((await versions.getVersion(seen.id)).status, 'draft', 'ghi cấu hình hỏng thì vẫn là nháp');
    assert.equal((await versions.publish(seen.id, liveFingerprint, latest.fingerprint)).status, 'published');
    assert.equal(live, 'Bản B');
  } finally { unbind(); }
}));

test('đã đăng bản khác rồi thì quay về nội dung cũ là một lần đăng mới', withStore(async () => {
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const { id } = publishedPost();
  const b = posts.updatePost(id, { content: 'Bài B', status: 'scheduled', scheduledAt: later }) as any;
  b.status = 'published';
  b.results = { [targetKey]: { status: 'ok', url: 'https://www.facebook.com/groups/9/posts/2' } };
  const a = posts.updatePost(id, { content: 'Bài A', status: 'scheduled', scheduledAt: later }) as any;
  assert.equal(a.results, undefined);
  assert.equal(a.retryOnly, undefined);
}));

test('bản mới đăng hỏng hẳn thì quay về nội dung cũ vẫn lấy lại kết quả', withStore(async () => {
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const { id } = publishedPost();
  const b = posts.updatePost(id, { content: 'Bài B', status: 'scheduled', scheduledAt: later }) as any;
  b.status = 'failed';
  b.results = { [targetKey]: { status: 'failed' } };
  const a = posts.updatePost(id, { content: 'Bài A', status: 'scheduled', scheduledAt: later }) as any;
  assert.equal(a.results[targetKey].url, URL_A);
}));

test('lưu nháp bài đã đăng: vẫn quét bài đang sống và bình luận đầu đang chờ vẫn gửi', withStore(async () => {
  const { id } = publishedPost();
  const draft = posts.updatePost(id, { content: 'Bài B', status: 'draft' }) as any;
  assert.deepEqual(watchedPostUrls('a1'), [URL_A]);
  let sent = 0;
  await runFirstComment({ postId: id, targetKey, accountId: 'a1', actAs: '', url: URL_A, text: 'link' }, {
    comment: async (_a: unknown, _u: string, o: { beforeSend?: () => void }) => { o.beforeSend!(); sent++; },
  } as never);
  assert.equal(sent, 1);
  assert.equal(draft.stash.results[targetKey].firstComment.status, 'ok');
  assert.equal(draft.results, undefined);
}));

test('bình luận đầu của bản đăng lại không bị khoá chống trùng của bản cũ nuốt', () => {
  const key = (n: number) => firstCommentTask({ id: 'p', firstComment: { text: 'link', delaySec: 60 } },
    { accountId: 'a1', type: 'group', targetId: '9' }, { status: 'ok', url: `https://www.facebook.com/groups/9/posts/${n}` })!.dedupeKey;
  assert.notEqual(key(1), key(2));
});

test('mọi thao tác ghi dưới tên Page đều kiểm tư cách trước', () => {
  const source = readFileSync('backend/modules/social/social/browser.ts', 'utf8');
  for (const name of ['createPost', 'createReel', 'createStory', 'createComment', 'engagePost', 'replyToComment', 'hideComment', 'privateReplyComment']) {
    const body = source.split(`export async function ${name}(`)[1].split('\nexport ')[0];
    assert.match(body, /assertActingAs\(s, actAs\)/, name);
  }
});

test('gửi tay: hai lượt chồng nhau cùng chắc chắn hỏng thì trả cuộc cho bot', withTestDb(async () => {
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let calls = 0;
  const reached = Promise.withResolvers<void>();
  const { inbox, post } = await sender(async () => {
    const mine = calls++;
    if (calls === 2) reached.resolve();
    await gates[mine].promise;
    throw Object.assign(new Error('Zalo từ chối'), { code: null });
  });
  const first = post('một'), second = post('hai');
  await reached.promise;
  gates[0].resolve(); await first;
  assert.equal(await inbox.isTakenOver('fb:p1:a'), true, 'lượt kia còn đang gửi');
  gates[1].resolve(); await second;
  assert.equal(await inbox.isTakenOver('fb:p1:a'), false);
}));

test('Zalo cá nhân: tin nhóm bot không trả lời vẫn ghi người gửi', async () => {
  const saved: { sender?: string }[] = [];
  const channel = new ZaloPersonal({
    id: 'zalo', sessionFile: '/nonexistent/zalo-session.json', replyEngine: {}, getConfig: () => ({}), reportError: (_c: string, m: string) => assert.fail(m),
    inbox: { recordMessage: async (_c: string, _t: string, message: { sender?: string }) => { saved.push(message); } },
  } as never);
  let receive!: (msg: unknown) => Promise<void>;
  await channel._attachListeners({ listener: { on: (event: string, fn: never) => { if (event === 'message') receive = fn; }, start: () => {} } } as never);
  const { ThreadType } = await import('zca-js');
  await receive({ type: ThreadType.Group, threadId: 'g1', isSelf: false, data: { content: 'chốt 3 áo', dName: 'Lan', uidFrom: '42', msgId: '1' } });
  assert.equal(saved[0]?.sender, '42');
});

test('phát hành: đang ghi cấu hình thì không sửa hay xoá được nháp', withTestDb(async () => {
  let live = 'Xưng em.';
  const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const unbind = registerPromptOwner({ id: 'test.lock', label: 't', description: 't', maxLength: 100, read: () => live, write: async (v: string) => { writing.resolve(); await release.promise; live = v; } } as never);
  try {
    const draft = await versions.createDraft('test.lock', { content: 'Bản A', changeSummary: 'a' });
    const liveFingerprint = (await versions.listVersions('test.lock')).find((v) => v.status === 'published')!.fingerprint;
    const publishing = versions.publish(draft.id, liveFingerprint, draft.fingerprint);
    await writing.promise;
    assert.equal((await versions.getVersion(draft.id)).status, 'draft', 'chưa ghi xong thì chưa gọi là đã phát hành');
    await assert.rejects(versions.updateDraft(draft.id, { content: 'Bản B', changeSummary: 'b', expectedFingerprint: draft.fingerprint }), /đang được phát hành/);
    await assert.rejects(versions.deleteDraft(draft.id), /đang được phát hành/);
    release.resolve();
    assert.equal((await publishing).status, 'published');
  } finally { unbind(); }
}));

test('thử lại: tắt viết lại bằng AI mà chưa lưu thì phải lưu trước', () => {
  const saved = { content: 'A', format: 'status', targets: [], aiRewrite: true };
  assert.equal(unsavedForRetry(saved, { ...saved, aiRewrite: false }), true);
});
