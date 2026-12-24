import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Meta huỷ đăng ký Trang khi webhook lỗi quá lâu (máy tắt qua đêm) và không tự bật lại.
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

test('mở app → đăng ký lại mọi Trang có token; chưa có mạng thì 5 phút thử lại, được rồi thì mỗi giờ; tắt app thì dừng', async () => {
  const realGet = http.get, realPost = http.post;
  const posts: string[] = [], errors: string[] = [];
  let offline = true;
  http.get = (async (_url: string, o: { params: { access_token: string } }) => {
    if (offline) throw new Error('mất mạng');
    return { status: 200, data: { id: o.params.access_token.slice(1), name: 'Shop' } };
  }) as never;
  http.post = (async (url: string) => { posts.push(url.split('/').at(-2)!); return { status: 200, data: { success: true } }; }) as never;
  mock.timers.enable({ apis: ['setTimeout'] });
  const page = new FacebookPage({
    getConfig: () => ({ facebook: { pages: [{ id: '1', token: 't1' }, { id: '2', token: 't2' }, { id: '3' }] } }),
    reportError: (_c: string, e: string) => errors.push(e), replyEngine: {} as never, inbox: {} as never,
  });
  const later = async (ms: number) => { mock.timers.tick(ms); await new Promise(setImmediate); };
  try {
    await page.start!();
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Trang 1.*Trang 2/);
    await later(5 * 60e3);
    assert.equal(errors.length, 1, 'lỗi y như cũ thì không ghi nhật ký lần nữa');
    offline = false;
    await later(5 * 60e3 - 1);
    assert.deepEqual(posts, []);
    await later(1);
    assert.deepEqual(posts, ['1', '2']);
    await later(3600e3 - 1);
    assert.equal(posts.length, 2);
    await later(1);
    assert.equal(posts.length, 4);
    page.stop!();
    await later(2 * 3600e3);
    assert.equal(posts.length, 4);
  } finally {
    page.stop?.();
    mock.timers.reset();
    http.get = realGet; http.post = realPost;
  }
});
