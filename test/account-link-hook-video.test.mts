// Không đăng dưới nick khác (P1-008), không bình luận nhầm bài (P1-005), bản hook giữ thân bài (P1-013), video không gửi đôi (P1-012).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const store = await import('../dist/backend/infrastructure/store.js');
const accounts = await import('../dist/backend/modules/social/accounts/accounts.js');
const browser = await import('../dist/backend/modules/social/social/browser.js');
const { firstCommentTask } = await import('../dist/backend/modules/social/social/first-comment.js');
const { withHook } = await import('../dist/backend/modules/video-studio/hook-variants.mjs');
const { sendForMedia } = await import('../dist/backend/modules/social/ai/webchat/run.js');

test('xoá nick: bài hẹn về nháp, chỉ nối lại khi thêm đúng tài khoản đó', withTestDb(async () => {
  await store.initializeStore();
  try {
    const add = (label: string, user: string) => accounts.createAccount({ platform: 'facebook', label, cookies: `c_user=${user}; xs=x` }).id;
    const a = add('A', '111');
    add('B', '222');
    const db = store.getDb();
    db.posts = [{ id: 'p', status: 'scheduled', scheduledAt: '2030-01-01T00:00:00.000Z', targets: [{ accountId: a, type: 'profile', targetId: '' }] }];
    db.actionLog = [{ accountId: a, platform: 'facebook' }];
    assert.equal((await accounts.deleteAccount(a)).drafted, 1);
    assert.equal(db.posts[0].status, 'draft');
    store.healOrphans();
    assert.equal(db.posts[0].targets[0].accountId, a, 'không được chuyển sang nick B');
    const again = add('A mới', '111');
    assert.equal(db.posts[0].targets[0].accountId, again);
  } finally { await store.flushDb(); }
}));

test('bình luận đầu chỉ xếp hàng khi có link đúng một bài', () => {
  const task = (url: string) => firstCommentTask({ id: 'p', firstComment: { text: 'link', delaySec: 45 } }, { accountId: 'a', type: 'group', targetId: '9' }, { status: 'ok', url });
  for (const url of ['https://www.facebook.com/groups/99', 'https://www.facebook.com/me', 'https://www.facebook.com/profile.php?id=5', 'https://www.facebook.com/some.page', '']) assert.equal(task(url), null, url);
  for (const url of ['https://www.facebook.com/groups/99/posts/123/', 'https://www.facebook.com/groups/99/permalink/123', 'https://www.facebook.com/an.page/posts/pfbid0abc',
    'https://www.facebook.com/permalink.php?story_fbid=pfbid0abc&id=5', 'https://www.facebook.com/reel/123']) assert.ok(task(url), url);
});

test('link bài lấy từ phản hồi tạo bài, không lấy link đính kèm trong bài', () => {
  const body = [
    JSON.stringify({ data: { feed: { url: 'https://www.facebook.com/khac/posts/1' } } }),
    JSON.stringify({ data: { story_create: { story: { attachments: [{ url: 'https://www.facebook.com/khac/posts/2' }], url: 'https://www.facebook.com/groups/9/posts/3/' } } } }),
  ].join('\n');
  assert.equal(browser.postLinkFromResponse(body), 'https://www.facebook.com/groups/9/posts/3/');
  assert.equal(browser.postLinkFromResponse('<html>lỗi</html>'), null);
});

test('bản hook video sản phẩm chỉ thay lời cảnh 1, giữ thân bài, CTA và thời lượng', () => {
  const [sheet] = withHook([{ id: 'sheet-0', duration: 30, opening: 'Mở cũ.', narration: 'Mở cũ. Thân bài. Đặt hàng ngay.', mediaType: 'video', fitClip: true }], { text: 'Hook mới!', title: 't' });
  assert.equal(sheet.narration, 'Hook mới! Thân bài. Đặt hàng ngay.');
  assert.equal(sheet.duration, 30);
});

test('video: gửi đúng một lần; lỗi sau khi gửi thì báo có thể đã gửi', async () => {
  const driver = (fail: 'before' | 'after') => ({
    async send(_page: any, _prompt: string, opts: any) {
      if (fail === 'before') throw new Error('không đính kèm được ảnh');
      await opts.beforeSubmit();
    },
    async readMedia() { throw new Error('quá thời gian chờ'); },
  });
  await assert.rejects(sendForMedia(driver('after') as any, {} as any, 'video', 'p'), /có thể đã được gửi.*quá thời gian chờ/);
  await assert.rejects(sendForMedia(driver('before') as any, {} as any, 'video', 'p'), (e: Error) => !/có thể đã/.test(e.message));
});
