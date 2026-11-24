import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { RequestContext } = await import('../apps/chat-hub/dist/http/context.mjs');
const { SessionStore, LoginThrottle, realIp, viaTunnel } = await import('../apps/chat-hub/dist/http/auth.mjs');

function fakeContext(method: string, url: string, session: unknown = null, headers: Record<string, string> = {}, body = '') {
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url, headers, socket: { remoteAddress: '127.0.0.1' } });
  const res = { status: 0, headers: {} as Record<string, string>, body: '', writeHead(code: number, h: Record<string, string> = {}) { this.status = code; this.headers = h; }, end(b = '') { this.body = String(b); } };
  const ctx = new RequestContext(req as never, res as never);
  ctx.session = session as never;
  return { ctx, res };
}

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
