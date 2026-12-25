import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

// Đọc cấu hình → chờ mạng → ghi: phần người dùng vừa lưu trong lúc chờ không được mất.
const { ZaloOA } = await import('../dist/backend/modules/chat-hub/channels/zalo-oa.mjs');
const { schedulePosts } = await import('../dist/backend/modules/chat-hub/domain/post-scheduler.mjs');
const { createPostChannels } = await import('../dist/backend/modules/chat-hub/domain/post-channels.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

function zalo(t: TestContext, duringFirstCall: (cfg: Record<string, any>) => void, reply = (n: number) => ({ access_token: 'access' + n, refresh_token: 'refresh' + n } as object)) {
  const cfg: Record<string, any> = { zaloOA: { appId: '1', secretKey: 's', refreshToken: 'OLD' } };
  const used: string[] = [];
  t.mock.method(http, 'post', async (_url: string, form: URLSearchParams) => {
    used.push(form.get('refresh_token')!);
    if (used.length === 1) duringFirstCall(cfg);
    return { status: 200, data: reply(used.length) };
  });
  const oa = new ZaloOA({ replyEngine: {} as never, inbox: {} as never, reportError: () => {}, getConfig: () => cfg, patchConfig: (p) => { Object.assign(cfg, p); } });
  return { oa, cfg, used };
}

test('Zalo OA: lưu refresh token mới khi đang làm mới thì giữ giá trị mới và làm mới theo nó', async (t) => {
  const { oa, cfg, used } = zalo(t, (c) => { c.zaloOA = { ...c.zaloOA, refreshToken: 'NEW' }; });
  await oa.refreshToken();
  assert.deepEqual(used, ['OLD', 'NEW']);
  assert.equal(cfg.zaloOA.accessToken, 'access2');
  assert.equal(cfg.zaloOA.refreshToken, 'refresh2');
});

test('Zalo OA: sửa trường khác khi đang làm mới thì trường đó và token mới đều được giữ', async (t) => {
  const { oa, cfg, used } = zalo(t, (c) => { c.zaloOA = { ...c.zaloOA, verifyContent: 'mới' }; });
  await oa.refreshToken();
  assert.deepEqual(used, ['OLD']);
  assert.equal(cfg.zaloOA.verifyContent, 'mới');
  assert.equal(cfg.zaloOA.refreshToken, 'refresh1');
});

test('Zalo OA: sửa Secret key khi lượt cũ đang bị từ chối thì thử lại, không báo lỗi của khoá cũ', async (t) => {
  const { oa, cfg, used } = zalo(t, (c) => { c.zaloOA = { ...c.zaloOA, secretKey: 'đúng' }; },
    (n) => (n === 1 ? { error_name: 'Invalid secret key' } : { access_token: 'a', refresh_token: 'b' }));
  await oa.refreshToken();
  assert.deepEqual(used, ['OLD', 'OLD']);
  assert.equal(oa.tokenError, '');
  assert.equal(cfg.zaloOA.accessToken, 'a');
});

test('gia hạn Threads: tài khoản vừa gỡ không quay lại, tài khoản vừa nối không mất', async (t) => {
  const account = (id: string, token: string) => ({ id, name: id, token, expiresAt: 1 });
  const cfg: Record<string, any> = { facebook: { pages: [] }, publishing: { threads: [account('keep', 't-keep'), account('gone', 't-gone')] } };
  t.mock.method(http, 'get', async () => {
    cfg.publishing = { ...cfg.publishing, telegram: [{ id: 'tg-new' }], threads: [...cfg.publishing.threads.filter((k: { id: string }) => k.id !== 'gone' && k.id !== 'added'), account('added', 't-added')] };
    return { status: 200, data: { access_token: 'renewed', expires_in: 100 } };
  });
  const erp = { duePosts: async () => [] };
  await schedulePosts({ erp, getConfig: () => cfg, patchConfig: (p: object) => { Object.assign(cfg, p); }, reportError: () => {}, listChannels: () => [], browserPool: null, startTimers: false } as never).tick();
  assert.deepEqual(cfg.publishing.threads.map((k: { id: string; token: string }) => [k.id, k.token]), [['keep', 'renewed'], ['added', 't-added']]);
  assert.deepEqual(cfg.publishing.telegram, [{ id: 'tg-new' }]);
});

test('nối kênh đăng: kênh khác được lưu trong lúc chờ nền tảng trả lời không bị ghi đè', async (t) => {
  const cfg: Record<string, any> = { facebook: { pages: [] }, publishing: {} };
  t.mock.method(http, 'get', async () => {
    cfg.publishing = { ...cfg.publishing, wordpress: [{ id: 'blog' }] };
    return { status: 200, data: { ok: true, result: { id: 7, title: 'Kênh' } } };
  });
  const channels = createPostChannels({ getConfig: () => cfg, patchConfig: (p) => { Object.assign(cfg, p); } });
  assert.equal(await channels.connectorFor('telegram')!({ token: 'tk', chat: '@shop' }, channels.posting()), null);
  assert.deepEqual(cfg.publishing.wordpress, [{ id: 'blog' }]);
  assert.equal(cfg.publishing.telegram[0].chat, '@shop');
});
