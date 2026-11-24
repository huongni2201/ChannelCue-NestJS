import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { Router } = await import('../apps/kenh-chat/dist/http/router.mjs');
const { RequestContext } = await import('../apps/kenh-chat/dist/http/context.mjs');
const { SessionStore, LoginThrottle, realIp, viaTunnel } = await import('../apps/kenh-chat/dist/http/auth.mjs');

function fakeContext(method: string, url: string, session: unknown = null, headers: Record<string, string> = {}, body = '') {
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url, headers, socket: { remoteAddress: '127.0.0.1' } });
  const res = { status: 0, headers: {} as Record<string, string>, body: '', writeHead(code: number, h: Record<string, string> = {}) { this.status = code; this.headers = h; }, end(b = '') { this.body = String(b); } };
  const ctx = new RequestContext(req as never, res as never);
  ctx.session = session as never;
  return { ctx, res };
}

test('Router khớp chính xác theo method, "*" khớp mọi method, thứ tự đầu tiên thắng', async () => {
  const calls: string[] = [];
  const router = new Router()
    .add('GET', '/a', 'public', () => { calls.push('get-a'); })
    .add('*', '/a', 'public', () => { calls.push('any-a'); })
    .add('POST', '/b', 'public', () => { calls.push('post-b'); });
  assert.equal(await router.dispatch(fakeContext('GET', '/a').ctx), true);
  assert.equal(await router.dispatch(fakeContext('PUT', '/a').ctx), true);
  assert.equal(await router.dispatch(fakeContext('GET', '/b').ctx), false);
  assert.equal(await router.dispatch(fakeContext('POST', '/b').ctx), true);
  assert.deepEqual(calls, ['get-a', 'any-a', 'post-b']);
});

test('Router khớp tiền tố "…*" và RegExp', async () => {
  const hits: string[] = [];
  const router = new Router()
    .add('GET', '/api/erp/*', 'public', (c: { path: string }) => { hits.push('prefix:' + c.path); })
    .add('GET', /^\/x\/\d+$/, 'public', (c: { path: string }) => { hits.push('re:' + c.path); });
  await router.dispatch(fakeContext('GET', '/api/erp/doi').ctx);
  await router.dispatch(fakeContext('GET', '/x/42').ctx);
  assert.equal(await router.dispatch(fakeContext('GET', '/x/abc').ctx), false);
  assert.deepEqual(hits, ['prefix:/api/erp/doi', 're:/x/42']);
});

test('Router kiểm quyền: any-session cần phiên (401), owner-only chặn nhân viên (403)', async () => {
  let ran = 0;
  const router = new Router()
    .add('GET', '/s', 'any-session', () => { ran++; })
    .add('GET', '/o', 'owner-only', () => { ran++; });
  const noSession = fakeContext('GET', '/s');
  await router.dispatch(noSession.ctx);
  assert.equal(noSession.res.status, 401);
  assert.deepEqual(JSON.parse(noSession.res.body), { loi: 'Chưa đăng nhập.' });
  const staff = fakeContext('GET', '/o', { vai: 'nv', id: 'n1' });
  await router.dispatch(staff.ctx);
  assert.equal(staff.res.status, 403);
  assert.deepEqual(JSON.parse(staff.res.body), { loi: 'Tài khoản nhân viên chỉ dùng Hộp thư.' });
  assert.equal(ran, 0);
  await router.dispatch(fakeContext('GET', '/s', { vai: 'nv', id: 'n1' }).ctx);
  await router.dispatch(fakeContext('GET', '/o', { vai: 'chu' }).ctx);
  assert.equal(ran, 2);
});

test('RequestContext.readBody từ chối thân quá lớn', async () => {
  const { ctx } = fakeContext('POST', '/p', null, {}, 'x'.repeat(100));
  await assert.rejects(ctx.readBody(10), { message: 'quá lớn' });
});

test('LoginThrottle chặn sau 10 lần sai theo từng IP', () => {
  const throttle = new LoginThrottle();
  for (let i = 0; i < 10; i++) { assert.equal(throttle.tooMany('1.1.1.1'), false); throttle.fail('1.1.1.1'); }
  assert.equal(throttle.tooMany('1.1.1.1'), true);
  assert.equal(throttle.tooMany('2.2.2.2'), false);
});

test('realIp chỉ tin header khi socket là máy này, lấy phần cuối của x-forwarded-for', () => {
  const local = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } };
  assert.equal(realIp(local as never), '2.2.2.2');
  const remote = { socket: { remoteAddress: '8.8.8.8' }, headers: { 'x-forwarded-for': '1.1.1.1' } };
  assert.equal(realIp(remote as never), '8.8.8.8');
  assert.equal(viaTunnel(local as never), true);
  assert.equal(viaTunnel({ socket: { remoteAddress: '127.0.0.1' }, headers: {} } as never), false);
});

test('SessionStore: cookie và X-Phien, nhân viên bị xoá thì phiên hết hiệu lực, lưu qua file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-sess-'));
  try {
    const file = path.join(dir, '.phien.json');
    const store = new SessionStore(file);
    const owner = store.create({ vai: 'chu' });
    const staff = store.create({ vai: 'nv', id: 'n1' });
    const lookup = (id: string) => (id === 'n1' ? { id: 'n1', name: 'A', department: 'ban-hang' } : undefined);
    assert.deepEqual(store.resolve({ headers: { cookie: `phien=${owner}` } } as never, lookup), { vai: 'chu' });
    assert.deepEqual(store.resolve({ headers: { 'x-phien': staff } } as never, lookup), { vai: 'nv', id: 'n1', ten: 'A', boPhan: 'ban-hang' });
    assert.equal(store.resolve({ headers: {} } as never, lookup), null);
    assert.equal(new SessionStore(file).resolve({ headers: { cookie: `phien=${owner}` } } as never, lookup)?.vai, 'chu');
    assert.equal(store.resolve({ headers: { cookie: `phien=${staff}` } } as never, () => undefined), null);
    store.destroy(owner);
    assert.equal(store.resolve({ headers: { cookie: `phien=${owner}` } } as never, lookup), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SessionStore.destroyByStaff đăng xuất mọi phiên của nhân viên đó', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-sess-'));
  try {
    const store = new SessionStore(path.join(dir, '.phien.json'));
    const a1 = store.create({ vai: 'nv', id: 'a' });
    const a2 = store.create({ vai: 'nv', id: 'a' });
    const b = store.create({ vai: 'nv', id: 'b' });
    const lookup = (id: string) => ({ id, ten: id });
    store.destroyByStaff('a');
    for (const token of [a1, a2]) assert.equal(store.resolve({ headers: { cookie: `phien=${token}` } } as never, lookup), null);
    assert.equal(store.resolve({ headers: { cookie: `phien=${b}` } } as never, lookup)?.id, 'b');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
