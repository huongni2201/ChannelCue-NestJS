import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

// Kênh đăng bài: registry theo loại (domain/post-channels) và route /api/post-channels dùng nó.
const { withTestDb } = await import('./helpers/db.mts');
const { flushDb, getDb, initializeStore } = await import('../dist/backend/infrastructure/store.js');
const { addField } = await import('../dist/backend/infrastructure/fields.js');
const { createPostChannels } = await import('../dist/backend/modules/chat-hub/domain/post-channels.mjs');
const { PostChannelsController } = await import('../dist/backend/modules/chat-hub/http/controllers/post-channels.controller.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');

function setup(initial: Record<string, unknown> = {}, browserPool: unknown = { openLogin: async () => {}, publish: async () => ({ id: 'td-1' }) }) {
  const cfg: Record<string, any> = { facebook: { pages: [{ id: '111', name: 'Shop' }] }, publishing: { telegram: [{ id: 't1' }] }, ...initial };
  const patchConfig = (p: object) => Object.assign(cfg, p);
  const postChannels = createPostChannels({ getConfig: () => cfg, patchConfig, browserPool });
  const controller = new PostChannelsController({ config: { get: () => cfg }, patchConfig, browserPool, postChannels } as never);
  const call = async (body: object) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: '/api/post-channels', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
    const out: { status: number; body: any } = { status: 0, body: null };
    const res = { writeHead(status: number) { out.status = status; }, end(b = '') { out.body = JSON.parse(String(b)); } };
    await controller.updatePublishingChannel(req as never, res as never);
    return out;
  };
  return { cfg, call, postChannels };
}

test('Facebook Page sends messages and publishes posts through Graph API v27', async (t) => {
  const pages = [{ id: '123', name: 'Shop', token: 'page-token' }];
  const facebook = { pages };
  const { postChannels } = setup({ facebook });
  const channel = new FacebookPage({ getConfig: () => ({ facebook }) });
  const post = t.mock.method(http, 'post', async () => ({ status: 200, data: { id: 'published' } }));

  await channel.send('123:456', 'Chào bạn');
  assert.deepEqual(await postChannels.find('fb:123').publish({ content: 'Tin mới' }), { id: 'published' });
  assert.deepEqual(post.mock.calls.map(({ arguments: args }) => args[0]), [
    'https://graph.facebook.com/v27.0/123/messages',
    'https://graph.facebook.com/v27.0/123/feed',
  ]);
});

test('post-channels: loại không hỗ trợ trả 400, kể cả tên trùng thuộc tính Object', async () => {
  const { call } = setup();
  for (const kind of ['nope', 'x', 'constructor', '__proto__', undefined]) assert.deepEqual(await call({ kind }), { status: 400, body: { error: 'Loại kênh không hỗ trợ.' } });
});

test('post-channels: thiếu thông tin kết nối trả đúng thông báo', async () => {
  const { call } = setup();
  assert.equal((await call({ kind: 'wordpress', url: 'https://x.vn' })).body.error, 'Cần địa chỉ web, tên đăng nhập và Application Password.');
  assert.equal((await call({ kind: 'telegram' })).body.error, 'Cần Bot token và @kênh hoặc chat_id.');
  assert.equal((await call({ kind: 'threads' })).body.error, 'Cần Threads Access Token.');
  assert.equal((await call({ kind: 'facebook', id: 'abc', token: 'x' })).body.error, 'Cần ID Trang (dãy số) và Page Access Token.');
  assert.equal((await call({ kind: 'facebook', appSecret: 's' })).body.error, 'Cần App ID, App Secret và User Access Token.');
});

test('post-channels: prompt riêng của kênh và xoá kênh chỉ ghi cấu hình', async () => {
  const { call, cfg } = setup();
  const prompted = await call({ code: 'fb:111', prompt: 'viết ngắn' });
  assert.equal(prompted.body.publishingChannels.find((k: { code: string }) => k.code === 'fb:111').prompt, 'viết ngắn');
  assert.equal(cfg.publishing.prompt['fb:111'], 'viết ngắn');
  await call({ deleted: 'tg:t1' });
  assert.deepEqual(cfg.publishing.telegram, []);
  await call({ deleted: 'fb:111' });
  assert.deepEqual(cfg.facebook.pages, []);
});

test('post-channels: kênh trình duyệt nối qua loai fbcn/youtube (TikTok qua Buffer), lỗi mở Chrome trả 400', async () => {
  const ok = setup();
  const added = await ok.call({ kind: 'fbcn', name: 'Shop FB' });
  assert.equal(added.status, 200);
  assert.equal(ok.cfg.publishing.browser.length, 1);
  assert.deepEqual({ name: ok.cfg.publishing.browser[0].name, kind: ok.cfg.publishing.browser[0].kind }, { name: 'Shop FB', kind: 'fbcn' });
  assert.deepEqual(await ok.call({ kind: 'tiktok' }), { status: 400, body: { error: 'Loại kênh không hỗ trợ.' } });
  const bad = setup({}, { openLogin: async () => { throw new Error('no chrome\nstack'); } });
  assert.deepEqual(await bad.call({ kind: 'youtube' }), { status: 400, body: { error: 'Không mở được Chrome: no chrome' } });
  assert.equal(bad.cfg.publishing.browser, undefined);
});

test('post-channels: list giữ thứ tự loại và mã kênh, gộp prompt', () => {
  const { postChannels } = setup({
    facebook: { pages: [{ id: '1', name: 'A', ig: '9', instagramName: 'a_ig' }, { id: '2' }] },
    publishing: { prompt: { 'tg:7': 'giọng vui' }, threads: [{ id: '5', name: 'th', expiresAt: 123 }], telegram: [{ id: '7', name: 'Tin' }], wordpress: [{ id: 'x.vn', name: 'Blog' }], browser: [{ id: 'fbcn-1', name: 'FB', kind: 'fbcn', loggedIn: 1 }] },
  });
  assert.deepEqual(postChannels.list().map((k: { code: string; kind: string }) => [k.code, k.kind]), [
    ['fb:1', 'facebook'], ['fb:2', 'facebook'], ['ig:9', 'instagram'], ['th:5', 'threads'], ['tg:7', 'telegram'], ['wp:x.vn', 'wordpress'], ['td:fbcn-1', 'fbcn'],
  ]);
  const byCode = Object.fromEntries(postChannels.list().map((k: { code: string }) => [k.code, k]));
  assert.equal(byCode['fb:2'].name, 'Fanpage 2');
  assert.equal(byCode['ig:9'].name, '@a_ig');
  assert.equal(byCode['th:5'].expiresAt, 123);
  assert.equal(byCode['td:fbcn-1'].loggedIn, true);
  assert.equal(byCode['tg:7'].prompt, 'giọng vui');
  assert.equal(byCode['fb:1'].prompt, '');
});

test('post-channels: find trả tên hiển thị; mã lạ, kênh đã gỡ hoặc td khi chưa có trình duyệt thì undefined', () => {
  const cfg = { facebook: { pages: [{ id: '1', name: 'A', ig: '9', instagramName: 'a_ig' }] }, publishing: { telegram: [{ id: '7', name: 'Tin' }], browser: [{ id: 'tt-1', name: 'TT', kind: 'tiktok' }] } };
  const withPool = createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: {} });
  assert.deepEqual(['fb:1', 'ig:9', 'tg:7', 'td:tt-1'].map((c) => withPool.find(c)?.name), ['A', 'Instagram a_ig', 'Tin', 'TT']);
  for (const c of ['fb:404', 'zz:1', 'constructor', '']) assert.equal(withPool.find(c), undefined);
  assert.equal(createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: null }).find('td:tt-1'), undefined);
});

test('post-channels: remove ig chỉ xoá phần Instagram của Trang, mã lạ không đổi gì', () => {
  const { postChannels, cfg } = setup({ facebook: { appId: 'a', pages: [{ id: '1', name: 'A', ig: '9', instagramName: 'x' }] } });
  Object.assign(cfg, postChannels.remove('ig:9'));
  assert.deepEqual(cfg.facebook, { appId: 'a', pages: [{ id: '1', name: 'A', ig: undefined, instagramName: undefined }] });
  assert.equal(postChannels.remove('zz:1'), null);
});

test('post-channels: find().publish gọi đúng API của loại và trả { id } hoặc { loi }', async () => {
  const { postChannels } = setup({ publishing: { telegram: [{ id: '7', name: 'Tin', token: 'TOK', chat: '@kenh' }] } });
  const original = http.post;
  const calls: { url: string; body: any }[] = [];
  let reply: any = { status: 200, data: { ok: true, result: { message_id: 42 } } };
  http.post = async (url: string, body: unknown) => { calls.push({ url, body }); return reply; };
  try {
    assert.deepEqual(await postChannels.find('tg:7').publish({ content: 'xin chào' }), { id: '42' });
    assert.equal(calls[0].url, 'https://api.telegram.org/botTOK/sendMessage');
    assert.deepEqual(calls[0].body, { chat_id: '@kenh', text: 'xin chào' });
    reply = { status: 400, data: { ok: false, description: 'chat not found' } };
    assert.deepEqual(await postChannels.find('tg:7').publish({ content: 'x', image: 'http://a/b.jpg' }), { error: 'chat not found' });
    assert.equal(calls[1].url, 'https://api.telegram.org/botTOK/sendPhoto');
  } finally { http.post = original; }
});

test('post-channels: nối Buffer lưu khoá + các channel, publish gửi video R2 và trả { id, cho }', async () => {
  const { call, cfg, postChannels } = setup();
  const calls: any[] = [];
  const original = http.post;
  http.post = async (url: string, body: any, opts: any) => {
    calls.push({ url, body, auth: opts?.headers?.Authorization });
    if (/organizations/.test(body.query)) return { status: 200, data: { data: { account: { organizations: [{ id: 'o1' }] } } } };
    if (/channels\(/.test(body.query)) return { status: 200, data: { data: { channels: [{ id: 'c1', name: 'shop.tt', service: 'tiktok' }, { id: 'c2', name: 'x', service: 'twitter' }] } } };
    return { status: 200, data: { data: { createPost: { __typename: 'PostActionSuccess', post: { id: 'p9' } } } } };
  };
  try {
    assert.equal((await call({ kind: 'buffer', key: 'BK' })).status, 200);
    assert.equal(cfg.publishing.bufferKey, 'BK');
    assert.deepEqual(cfg.publishing.buffer, [{ id: 'c1', name: 'shop.tt', service: 'tiktok' }]);
    assert.deepEqual(postChannels.list().find((k: any) => k.code === 'bf:c1'), { code: 'bf:c1', name: 'shop.tt', kind: 'tiktok', prompt: '' });
    const r = await postChannels.find('bf:c1').publish({ content: 'hi', media: ['https://media.x.vn/a.mp4'] });
    assert.deepEqual(r, { id: 'p9', pending: true });
    const last = calls.at(-1);
    assert.equal(last.url, 'https://api.buffer.com');
    assert.equal(last.auth, 'Bearer BK');
    assert.equal(last.body.variables.input.channelId, 'c1');
    assert.deepEqual(last.body.variables.input.assets, [{ video: { url: 'https://media.x.vn/a.mp4' } }]);
  } finally { http.post = original; }
});

test('post-channels: Buffer thiếu khoá / khoá sai / TikTok không có video / status trả link', async () => {
  assert.equal((await setup().call({ kind: 'buffer' })).body.error, 'Cần khoá API Buffer.');
  const { call, postChannels } = setup({ publishing: { bufferKey: 'BK', buffer: [{ id: 'c1', name: 'status', service: 'tiktok' }] } });
  assert.deepEqual(await postChannels.find('bf:c1').publish({ content: 'x' }), { error: 'TikTok bắt buộc có video — dán link video cho bài này' });
  const original = http.post;
  try {
    http.post = async () => ({ status: 200, data: { errors: [{ message: 'Unauthorized' }] } });
    assert.equal((await call({ kind: 'buffer', key: 'bad' })).body.error, 'Buffer từ chối khoá: Unauthorized');
    const status = (post: object) => { http.post = async () => ({ status: 200, data: { data: { post } } }); return postChannels.find('bf:c1').status('p1'); };
    assert.deepEqual(await status({ id: 'p1', status: 'sent', externalLink: 'https://tiktok.com/@a/video/1' }), { id: 'p1', link: 'https://tiktok.com/@a/video/1' });
    assert.deepEqual(await status({ id: 'p1', status: 'sending' }), { id: 'p1', pending: true });
    // Buffer báo lỗi: giữ id để kênh bị khoá, không đăng lại.
    assert.deepEqual(await status({ id: 'p1', status: 'error', error: { message: 'bị từ chối' } }), { id: 'p1', error: 'bị từ chối' });
    // Hỏi trạng thái lỗi mạng/5xx: vẫn là đang chờ, tuyệt đối không mất id (mất id là đăng lại được → trùng bài).
    http.post = async () => { throw new Error('timeout'); };
    assert.deepEqual(await postChannels.find('bf:c1').status('p1'), { id: 'p1', pending: true });
    http.post = async () => ({ status: 503, data: 'bad gateway' });
    assert.deepEqual(await postChannels.find('bf:c1').status('p1'), { id: 'p1', pending: true });
  } finally { http.post = original; }
});

test('post-channels: bài từ Sheet chỉ có media (không có anh) vẫn gửi ảnh cho Telegram/Instagram/Facebook; video thì bỏ qua', async () => {
  const { postChannels } = setup({ publishing: { telegram: [{ id: '7', name: 'Tin', token: 'TOK', chat: '@k' }] }, facebook: { pages: [{ id: '1', token: 'T', ig: '9' }] } });
  const original = http.post;
  const calls: { url: string; body: any }[] = [];
  http.post = async (url: string, body: any) => { calls.push({ url, body }); return { status: 200, data: { ok: true, result: { message_id: 1 }, id: 'x' } }; };
  try {
    await postChannels.find('tg:7').publish({ content: 'hi', media: ['https://m.x/a.mp4', 'https://m.x/a.jpg'] });
    assert.equal(calls[0].url, 'https://api.telegram.org/botTOK/sendPhoto');
    assert.equal(calls[0].body.photo, 'https://m.x/a.jpg');
    await postChannels.find('fb:1').publish({ content: 'hi', media: ['https://m.x/a.jpg'] });
    assert.match(calls[1].url, /\/1\/photos$/);
    assert.deepEqual(await postChannels.find('ig:9').publish({ content: 'hi', media: ['https://m.x/a.mp4'] }), { error: 'Instagram bắt buộc có ảnh — dán link ảnh cho bài này' });
  } finally { http.post = original; }
});

test('đăng bài: quá hạn hoặc đứt kết nối sau khi gửi là "chưa rõ", không gọi là lỗi; chưa gửi được thì vẫn là lỗi', async (t) => {
  const { postChannels } = setup({ facebook: { pages: [{ id: '111', name: 'Shop', token: 'p' }] }, publishing: {
    telegram: [{ id: 't1', token: 'bot', chat: '@c' }], wordpress: [{ id: 'w1', url: 'https://x.test', user: 'u', appPassword: 'm' }],
    threads: [{ id: 'th1', token: 'th' }], buffer: [{ id: 'c1', service: 'facebook' }], bufferKey: 'k' } });
  const ids = ['fb:111', 'tg:t1', 'wp:w1', 'th:th1', 'bf:c1'];
  const fail = (code: string) => Object.assign(new Error(code), { code });
  let reply: (url: string) => unknown = () => { throw fail('ECONNABORTED'); };
  t.mock.method(http, 'post', async (url: string) => reply(url));
  const publish = (id: string) => postChannels.find(id).publish({ content: 'Tin mới' });
  // Instagram/Threads: lần gọi đầu chỉ tạo bản nháp, mất mạng lúc đó chưa có gì lên trang
  const draftOk = (url: string) => (url.endsWith('/me/threads') ? { status: 200, data: { id: 'draft' } } : null);
  for (const id of ids) {
    reply = (url) => draftOk(url) ?? (() => { throw fail('ECONNABORTED'); })();
    const r = await publish(id);
    assert.equal(r.unknown, true, id);
    assert.match(r.error, /kiểm tra trên trang trước khi đăng lại/, id);
    reply = (url) => draftOk(url) ?? { status: 504, data: '<html>' };
    assert.equal((await publish(id)).unknown, true, id + ' 504');
    reply = () => { throw fail('ECONNREFUSED'); };
    assert.deepEqual(await publish(id), { error: 'ECONNREFUSED' }, id);
  }
  reply = () => { throw fail('ECONNABORTED'); };
  assert.deepEqual(await publish('th:th1'), { error: 'ECONNABORTED' });
});

test('post-channels: Page lĩnh vực khác hoặc chưa gán không đăng được, không gọi mạng, vẫn gỡ được', async (t) => {
  await withTestDb(async () => {
    await initializeStore();
    try {
      const fashion = addField('Thời trang').id;
      getDb().pageFields = { '1': 'default', '2': fashion };
      const post = t.mock.method(http, 'post', async () => ({ status: 200, data: { id: 'ok' } }));
      const { postChannels, call, cfg } = setup({ facebook: { pages: [
        { id: '1', name: 'A', token: 'gia', ig: '91' }, { id: '2', name: 'B', token: 'gia', ig: '92' }, { id: '3', name: 'C', token: 'gia' },
      ] } });
      for (const code of ['fb:2', 'ig:92', 'fb:3']) {
        await assert.rejects(postChannels.find(code)!.publish({ content: 'x', image: 'https://x.vn/a.jpg' }), /không thuộc lĩnh vực mặc định/, code);
        assert.match(postChannels.find(code)!.blocked!, /không thuộc lĩnh vực mặc định/);
      }
      assert.equal(post.mock.callCount(), 0);
      const blocked = postChannels.list().filter((c: { blocked?: string }) => c.blocked).map((c: { code: string }) => c.code);
      assert.deepEqual(blocked, ['fb:2', 'fb:3', 'ig:92']);
      assert.equal(postChannels.find('fb:1')!.blocked, undefined);
      assert.deepEqual(await postChannels.find('fb:1')!.publish({ content: 'x' }), { id: 'ok' });
      assert.equal((await call({ deleted: 'fb:2' })).status, 200);
      assert.deepEqual(cfg.facebook.pages.map((p: { id: string }) => p.id), ['1', '3']);
    } finally { getDb().fields = []; await flushDb(); }
  })();
});
