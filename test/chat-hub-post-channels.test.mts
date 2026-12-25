import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

// Kênh đăng bài: registry theo loại (domain/post-channels) và route /api/post-channels dùng nó.
const { createPostChannels } = await import('../dist/backend/modules/chat-hub/domain/post-channels.mjs');
const { PostChannelsController } = await import('../dist/backend/modules/chat-hub/http/controllers/post-channels.controller.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');

function setup(initial: Record<string, unknown> = {}, browserPool: unknown = { openLogin: async () => {}, publish: async () => ({ id: 'td-1' }) }) {
  const cfg: Record<string, any> = { facebook: { pages: [{ id: '111', name: 'Shop' }] }, dangBai: { telegram: [{ id: 't1' }] }, ...initial };
  const patchConfig = (p: object) => Object.assign(cfg, p);
  const postChannels = createPostChannels({ getConfig: () => cfg, patchConfig, browserPool });
  const controller = new PostChannelsController({ config: { get: () => cfg }, patchConfig, browserPool, postChannels } as never);
  const call = async (body: object) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: '/api/post-channels', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
    const out: { status: number; body: any } = { status: 0, body: null };
    const res = { writeHead(status: number) { out.status = status; }, end(b = '') { out.body = JSON.parse(String(b)); } };
    await controller.postApiKenhDang(req as never, res as never);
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
  assert.deepEqual(await postChannels.find('fb:123').publish({ noiDung: 'Tin mới' }), { id: 'published' });
  assert.deepEqual(post.mock.calls.map(({ arguments: args }) => args[0]), [
    'https://graph.facebook.com/v27.0/123/messages',
    'https://graph.facebook.com/v27.0/123/feed',
  ]);
});

test('post-channels: loại không hỗ trợ trả 400, kể cả tên trùng thuộc tính Object', async () => {
  const { call } = setup();
  for (const loai of ['nope', 'x', 'constructor', '__proto__', undefined]) assert.deepEqual(await call({ loai }), { status: 400, body: { loi: 'Loại kênh không hỗ trợ.' } });
});

test('post-channels: thiếu thông tin kết nối trả đúng thông báo', async () => {
  const { call } = setup();
  assert.equal((await call({ loai: 'wordpress', url: 'https://x.vn' })).body.loi, 'Cần địa chỉ web, tên đăng nhập và Application Password.');
  assert.equal((await call({ loai: 'telegram' })).body.loi, 'Cần Bot token và @kênh hoặc chat_id.');
  assert.equal((await call({ loai: 'threads' })).body.loi, 'Cần Threads Access Token.');
  assert.equal((await call({ loai: 'facebook', id: 'abc', token: 'x' })).body.loi, 'Cần ID Trang (dãy số) và Page Access Token.');
  assert.equal((await call({ loai: 'facebook', appSecret: 's' })).body.loi, 'Cần App ID, App Secret và User Access Token.');
});

test('post-channels: prompt riêng của kênh và xoá kênh chỉ ghi cấu hình', async () => {
  const { call, cfg } = setup();
  const prompted = await call({ ma: 'fb:111', prompt: 'viết ngắn' });
  assert.equal(prompted.body.kenhDang.find((k: { ma: string }) => k.ma === 'fb:111').prompt, 'viết ngắn');
  assert.equal(cfg.dangBai.prompt['fb:111'], 'viết ngắn');
  await call({ xoa: 'tg:t1' });
  assert.deepEqual(cfg.dangBai.telegram, []);
  await call({ xoa: 'fb:111' });
  assert.deepEqual(cfg.facebook.pages, []);
});

test('post-channels: kênh trình duyệt nối qua loai fbcn/youtube (TikTok qua Buffer), lỗi mở Chrome trả 400', async () => {
  const ok = setup();
  const added = await ok.call({ loai: 'fbcn', ten: 'Shop FB' });
  assert.equal(added.status, 200);
  assert.equal(ok.cfg.dangBai.trinhDuyet.length, 1);
  assert.deepEqual({ ten: ok.cfg.dangBai.trinhDuyet[0].ten, loai: ok.cfg.dangBai.trinhDuyet[0].loai }, { ten: 'Shop FB', loai: 'fbcn' });
  assert.deepEqual(await ok.call({ loai: 'tiktok' }), { status: 400, body: { loi: 'Loại kênh không hỗ trợ.' } });
  const bad = setup({}, { openLogin: async () => { throw new Error('no chrome\nstack'); } });
  assert.deepEqual(await bad.call({ loai: 'youtube' }), { status: 400, body: { loi: 'Không mở được Chrome: no chrome' } });
  assert.equal(bad.cfg.dangBai.trinhDuyet, undefined);
});

test('post-channels: list giữ thứ tự loại và mã kênh, gộp prompt', () => {
  const { postChannels } = setup({
    facebook: { pages: [{ id: '1', name: 'A', ig: '9', igTen: 'a_ig' }, { id: '2' }] },
    dangBai: { prompt: { 'tg:7': 'giọng vui' }, threads: [{ id: '5', ten: 'th', het: 123 }], telegram: [{ id: '7', ten: 'Tin' }], wordpress: [{ id: 'x.vn', ten: 'Blog' }], trinhDuyet: [{ id: 'fbcn-1', ten: 'FB', loai: 'fbcn', dn: 1 }] },
  });
  assert.deepEqual(postChannels.list().map((k: { ma: string; loai: string }) => [k.ma, k.loai]), [
    ['fb:1', 'facebook'], ['fb:2', 'facebook'], ['ig:9', 'instagram'], ['th:5', 'threads'], ['tg:7', 'telegram'], ['wp:x.vn', 'wordpress'], ['td:fbcn-1', 'fbcn'],
  ]);
  const byCode = Object.fromEntries(postChannels.list().map((k: { ma: string }) => [k.ma, k]));
  assert.equal(byCode['fb:2'].ten, 'Fanpage 2');
  assert.equal(byCode['ig:9'].ten, '@a_ig');
  assert.equal(byCode['th:5'].het, 123);
  assert.equal(byCode['td:fbcn-1'].dn, true);
  assert.equal(byCode['tg:7'].prompt, 'giọng vui');
  assert.equal(byCode['fb:1'].prompt, '');
});

test('post-channels: find trả tên hiển thị; mã lạ, kênh đã gỡ hoặc td khi chưa có trình duyệt thì undefined', () => {
  const cfg = { facebook: { pages: [{ id: '1', name: 'A', ig: '9', igTen: 'a_ig' }] }, dangBai: { telegram: [{ id: '7', ten: 'Tin' }], trinhDuyet: [{ id: 'tt-1', ten: 'TT', loai: 'tiktok' }] } };
  const withPool = createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: {} });
  assert.deepEqual(['fb:1', 'ig:9', 'tg:7', 'td:tt-1'].map((c) => withPool.find(c)?.name), ['A', 'Instagram a_ig', 'Tin', 'TT']);
  for (const c of ['fb:404', 'zz:1', 'constructor', '']) assert.equal(withPool.find(c), undefined);
  assert.equal(createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: null }).find('td:tt-1'), undefined);
});

test('post-channels: remove ig chỉ xoá phần Instagram của Trang, mã lạ không đổi gì', () => {
  const { postChannels, cfg } = setup({ facebook: { appId: 'a', pages: [{ id: '1', name: 'A', ig: '9', igTen: 'x' }] } });
  Object.assign(cfg, postChannels.remove('ig:9'));
  assert.deepEqual(cfg.facebook, { appId: 'a', pages: [{ id: '1', name: 'A', ig: undefined, igTen: undefined }] });
  assert.equal(postChannels.remove('zz:1'), null);
});

test('post-channels: find().publish gọi đúng API của loại và trả { id } hoặc { loi }', async () => {
  const { postChannels } = setup({ dangBai: { telegram: [{ id: '7', ten: 'Tin', token: 'TOK', chat: '@kenh' }] } });
  const original = http.post;
  const calls: { url: string; body: any }[] = [];
  let reply: any = { status: 200, data: { ok: true, result: { message_id: 42 } } };
  http.post = async (url: string, body: unknown) => { calls.push({ url, body }); return reply; };
  try {
    assert.deepEqual(await postChannels.find('tg:7').publish({ noiDung: 'xin chào' }), { id: '42' });
    assert.equal(calls[0].url, 'https://api.telegram.org/botTOK/sendMessage');
    assert.deepEqual(calls[0].body, { chat_id: '@kenh', text: 'xin chào' });
    reply = { status: 400, data: { ok: false, description: 'chat not found' } };
    assert.deepEqual(await postChannels.find('tg:7').publish({ noiDung: 'x', anh: 'http://a/b.jpg' }), { loi: 'chat not found' });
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
    assert.equal((await call({ loai: 'buffer', key: 'BK' })).status, 200);
    assert.equal(cfg.dangBai.bufferKey, 'BK');
    assert.deepEqual(cfg.dangBai.buffer, [{ id: 'c1', ten: 'shop.tt', service: 'tiktok' }]);
    assert.deepEqual(postChannels.list().find((k: any) => k.ma === 'bf:c1'), { ma: 'bf:c1', ten: 'shop.tt', loai: 'tiktok', prompt: '' });
    const r = await postChannels.find('bf:c1').publish({ noiDung: 'hi', media: ['https://media.x.vn/a.mp4'] });
    assert.deepEqual(r, { id: 'p9', cho: true });
    const last = calls.at(-1);
    assert.equal(last.url, 'https://api.buffer.com');
    assert.equal(last.auth, 'Bearer BK');
    assert.equal(last.body.variables.input.channelId, 'c1');
    assert.deepEqual(last.body.variables.input.assets, [{ video: { url: 'https://media.x.vn/a.mp4' } }]);
  } finally { http.post = original; }
});

test('post-channels: Buffer thiếu khoá / khoá sai / TikTok không có video / status trả link', async () => {
  assert.equal((await setup().call({ loai: 'buffer' })).body.loi, 'Cần khoá API Buffer.');
  const { call, postChannels } = setup({ dangBai: { bufferKey: 'BK', buffer: [{ id: 'c1', ten: 'tt', service: 'tiktok' }] } });
  assert.deepEqual(await postChannels.find('bf:c1').publish({ noiDung: 'x' }), { loi: 'TikTok bắt buộc có video — dán link video cho bài này' });
  const original = http.post;
  try {
    http.post = async () => ({ status: 200, data: { errors: [{ message: 'Unauthorized' }] } });
    assert.equal((await call({ loai: 'buffer', key: 'bad' })).body.loi, 'Buffer từ chối khoá: Unauthorized');
    const status = (post: object) => { http.post = async () => ({ status: 200, data: { data: { post } } }); return postChannels.find('bf:c1').status('p1'); };
    assert.deepEqual(await status({ id: 'p1', status: 'sent', externalLink: 'https://tiktok.com/@a/video/1' }), { id: 'p1', link: 'https://tiktok.com/@a/video/1' });
    assert.deepEqual(await status({ id: 'p1', status: 'sending' }), { id: 'p1', cho: true });
    // Buffer báo lỗi: giữ id để kênh bị khoá, không đăng lại.
    assert.deepEqual(await status({ id: 'p1', status: 'error', error: { message: 'bị từ chối' } }), { id: 'p1', loi: 'bị từ chối' });
    // Hỏi trạng thái lỗi mạng/5xx: vẫn là đang chờ, tuyệt đối không mất id (mất id là đăng lại được → trùng bài).
    http.post = async () => { throw new Error('timeout'); };
    assert.deepEqual(await postChannels.find('bf:c1').status('p1'), { id: 'p1', cho: true });
    http.post = async () => ({ status: 503, data: 'bad gateway' });
    assert.deepEqual(await postChannels.find('bf:c1').status('p1'), { id: 'p1', cho: true });
  } finally { http.post = original; }
});

test('post-channels: bài từ Sheet chỉ có media (không có anh) vẫn gửi ảnh cho Telegram/Instagram/Facebook; video thì bỏ qua', async () => {
  const { postChannels } = setup({ dangBai: { telegram: [{ id: '7', ten: 'Tin', token: 'TOK', chat: '@k' }] }, facebook: { pages: [{ id: '1', token: 'T', ig: '9' }] } });
  const original = http.post;
  const calls: { url: string; body: any }[] = [];
  http.post = async (url: string, body: any) => { calls.push({ url, body }); return { status: 200, data: { ok: true, result: { message_id: 1 }, id: 'x' } }; };
  try {
    await postChannels.find('tg:7').publish({ noiDung: 'hi', media: ['https://m.x/a.mp4', 'https://m.x/a.jpg'] });
    assert.equal(calls[0].url, 'https://api.telegram.org/botTOK/sendPhoto');
    assert.equal(calls[0].body.photo, 'https://m.x/a.jpg');
    await postChannels.find('fb:1').publish({ noiDung: 'hi', media: ['https://m.x/a.jpg'] });
    assert.match(calls[1].url, /\/1\/photos$/);
    assert.deepEqual(await postChannels.find('ig:9').publish({ noiDung: 'hi', media: ['https://m.x/a.mp4'] }), { loi: 'Instagram bắt buộc có ảnh — dán link ảnh cho bài này' });
  } finally { http.post = original; }
});

test('đăng bài: quá hạn hoặc đứt kết nối sau khi gửi là "chưa rõ", không gọi là lỗi; chưa gửi được thì vẫn là lỗi', async (t) => {
  const { postChannels } = setup({ facebook: { pages: [{ id: '111', name: 'Shop', token: 'p' }] }, dangBai: {
    telegram: [{ id: 't1', token: 'bot', chat: '@c' }], wordpress: [{ id: 'w1', url: 'https://x.test', user: 'u', mk: 'm' }],
    threads: [{ id: 'th1', token: 'th' }], buffer: [{ id: 'c1', service: 'facebook' }], bufferKey: 'k' } });
  const ids = ['fb:111', 'tg:t1', 'wp:w1', 'th:th1', 'bf:c1'];
  const fail = (code: string) => Object.assign(new Error(code), { code });
  let reply: (url: string) => unknown = () => { throw fail('ECONNABORTED'); };
  t.mock.method(http, 'post', async (url: string) => reply(url));
  const publish = (id: string) => postChannels.find(id).publish({ noiDung: 'Tin mới' });
  // Instagram/Threads: lần gọi đầu chỉ tạo bản nháp, mất mạng lúc đó chưa có gì lên trang
  const draftOk = (url: string) => (url.endsWith('/me/threads') ? { status: 200, data: { id: 'draft' } } : null);
  for (const id of ids) {
    reply = (url) => draftOk(url) ?? (() => { throw fail('ECONNABORTED'); })();
    const r = await publish(id);
    assert.equal(r.chuaRo, true, id);
    assert.match(r.loi, /kiểm tra trên trang trước khi đăng lại/, id);
    reply = (url) => draftOk(url) ?? { status: 504, data: '<html>' };
    assert.equal((await publish(id)).chuaRo, true, id + ' 504');
    reply = () => { throw fail('ECONNREFUSED'); };
    assert.deepEqual(await publish(id), { loi: 'ECONNREFUSED' }, id);
  }
  reply = () => { throw fail('ECONNABORTED'); };
  assert.deepEqual(await publish('th:th1'), { loi: 'ECONNABORTED' });
});
