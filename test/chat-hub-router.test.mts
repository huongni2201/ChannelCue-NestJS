import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

const { RequestContext } = await import('../dist/backend/modules/chat-hub/http/context.mjs');
const { realIp, viaTunnel } = await import('../dist/backend/modules/chat-hub/http/auth.mjs');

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

test('realIp chỉ tin header khi socket là máy này, lấy phần cuối của x-forwarded-for', () => {
  const local = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } };
  assert.equal(realIp(local as never), '2.2.2.2');
  const remote = { socket: { remoteAddress: '8.8.8.8' }, headers: { 'x-forwarded-for': '1.1.1.1' } };
  assert.equal(realIp(remote as never), '8.8.8.8');
  assert.equal(viaTunnel(local as never), true);
  assert.equal(viaTunnel({ socket: { remoteAddress: '127.0.0.1' }, headers: {} } as never), false);
});

test('realIp: khách tự gửi cf-connecting-ip hay x-real-ip qua proxy không đổi được IP', () => {
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '6.6.6.6', 'x-real-ip': '7.7.7.7', 'x-forwarded-for': '2.2.2.2' } };
  assert.equal(realIp(req as never), '2.2.2.2');
  assert.equal(realIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '3.3.3.3' } } as never), '3.3.3.3');
});
