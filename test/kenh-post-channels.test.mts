import assert from 'node:assert/strict';
import { test } from 'node:test';

// Route /api/kenh-dang: nhánh kiểm tra đầu vào (không gọi mạng) và các thao tác chỉ ghi cấu hình.
const { registerPostChannelRoutes } = await import('../apps/kenh-chat/dist/http/routes/post-channels.mjs');

function setup(initial: Record<string, unknown> = {}) {
  const cfg: Record<string, any> = { facebook: { pages: [{ id: '111', name: 'Shop' }] }, dangBai: { telegram: [{ id: 't1' }] }, ...initial };
  let handler: (ctx: unknown) => Promise<void> = async () => {};
  const router = { add: (_m: string, _p: string, _a: string, h: typeof handler) => { handler = h; } };
  registerPostChannelRoutes(router, {
    config: { get: () => cfg }, patchConfig: (p: object) => Object.assign(cfg, p), browserPool: { openLogin: async () => {} }, listPostChannels: () => ['list'],
  });
  const call = async (body: object) => {
    let out: { status: number; body: any } | undefined;
    await handler({ readBody: async () => Buffer.from(JSON.stringify(body)), json: (status: number, b: unknown) => { out = { status, body: b }; } });
    return out!;
  };
  return { cfg, call };
}

test('kenh-dang: loại không hỗ trợ trả 400', async () => {
  const { call } = setup();
  for (const loai of ['nope', 'x', undefined]) assert.deepEqual(await call({ loai }), { status: 400, body: { loi: 'Loại kênh không hỗ trợ.' } });
});

test('kenh-dang: thiếu thông tin kết nối trả đúng thông báo', async () => {
  const { call } = setup();
  assert.equal((await call({ loai: 'wordpress', url: 'https://x.vn' })).body.loi, 'Cần địa chỉ web, tên đăng nhập và Application Password.');
  assert.equal((await call({ loai: 'telegram' })).body.loi, 'Cần Bot token và @kênh hoặc chat_id.');
  assert.equal((await call({ loai: 'threads' })).body.loi, 'Cần Threads Access Token.');
  assert.equal((await call({ loai: 'facebook', id: 'abc', token: 'x' })).body.loi, 'Cần ID Trang (dãy số) và Page Access Token.');
  assert.equal((await call({ loai: 'facebook', appSecret: 's' })).body.loi, 'Cần App ID, App Secret và User Access Token.');
});

test('kenh-dang: prompt riêng của kênh và xoá kênh chỉ ghi cấu hình', async () => {
  const { call, cfg } = setup();
  assert.deepEqual((await call({ ma: 'fb:111', prompt: 'viết ngắn' })).body, { kenhDang: ['list'] });
  assert.equal(cfg.dangBai.prompt['fb:111'], 'viết ngắn');
  await call({ xoa: 'tg:t1' });
  assert.deepEqual(cfg.dangBai.telegram, []);
  await call({ xoa: 'fb:111' });
  assert.deepEqual(cfg.facebook.pages, []);
});
