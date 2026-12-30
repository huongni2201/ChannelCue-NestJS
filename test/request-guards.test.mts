import assert from 'node:assert/strict';
import { test } from 'node:test';
import { denyForwardedRequest } from '../dist/backend/modules/social/app.js';
import { ownsHost, prepareRequest } from '../dist/backend/modules/social/platforms/executor.js';

const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { ZaloOA } = await import('../dist/backend/modules/chat-hub/channels/zalo-oa.mjs');

function guard(url: string, headers: Record<string, string>, method = 'GET') {
  let status = 0;
  const res = { writeHead: (s: number) => { status = s; }, end: () => {} };
  const denied = denyForwardedRequest({ url, method, headers: { host: '127.0.0.1:8788', ...headers } }, res);
  return denied ? status : 0;
}

test('tunnel guard checks the normalized path, so dot segments cannot reach the local API', () => {
  const tunnel = { 'cf-connecting-ip': '1.2.3.4' };
  assert.equal(guard('/api/accounts', tunnel), 403);
  assert.equal(guard('/chat-hub/../api/accounts', tunnel), 403);
  assert.equal(guard('/chat-hub/%2e%2e/api/accounts', tunnel), 403);
  assert.equal(guard('/webhook/%2E%2E/api/run', tunnel, 'POST'), 403);
  assert.equal(guard('/webhook/facebook', tunnel, 'POST'), 0);
  assert.equal(guard('/chat-hub/web/messages', { ...tunnel, origin: 'https://shop.example' }, 'POST'), 0);
  // Snippet widget (website-card.tsx) và widget tự gọi API đều phải nằm dưới /chat-hub; /web/* ở gốc bị chặn qua tunnel.
  assert.equal(guard('/chat-hub/web/widget.js', tunnel), 0);
  assert.equal(guard('/web/widget.js', tunnel), 403);
});

test('tunnel guard opens only the phone page, never its management routes', () => {
  const tunnel = { 'cf-connecting-ip': '1.2.3.4' }, token = 'a'.repeat(32);
  for (const url of [`/phone/${token}`, `/phone/${token}/file/0`, `/phone/${token}/posted`]) assert.equal(guard(url, tunnel), 0, url);
  for (const url of ['/phone/', '/phone/short', `/phone/${token}/`, `/phone/${token}/file/../../../api/state`, `/phone/${token}/x`, '/api/posts/p1/phone-link', '/media/m_1.mp4', '/api/posts/p1/posted']) {
    assert.equal(guard(url, tunnel, 'POST'), 403, url);
  }
});

test('local API rejects foreign Host (DNS rebinding) and foreign Origin on writes (CSRF)', () => {
  assert.equal(guard('/api/accounts', { host: 'evil.example:8788' }), 403);
  assert.equal(guard('/api/accounts', { host: 'localhost:8788' }), 0);
  assert.equal(guard('/api/custom-ops', { origin: 'https://evil.example' }, 'POST'), 403);
  assert.equal(guard('/api/custom-ops', { origin: 'null' }, 'POST'), 403);
  assert.equal(guard('/api/custom-ops', { origin: 'http://127.0.0.1:8788' }, 'POST'), 0);
  assert.equal(guard('/api/custom-ops', { origin: 'chrome-extension://fjideiomhmbciojnpmlhljbaembafhei' }, 'POST'), 403);
  assert.equal(guard('/api/custom-ops', { origin: 'chrome-extension://abc' }, 'POST'), 403);
  assert.equal(guard('/api/custom-ops', { origin: 'http://localhost:3000' }, 'POST'), 403);
  assert.equal(guard('/api/custom-ops', { origin: 'http://localhost:5173' }, 'POST'), 0);
  assert.equal(guard('/api/custom-ops', {}, 'POST'), 0);
});

test('account cookies and tokens only go to the platform own domains', () => {
  assert.ok(ownsHost('facebook', 'www.facebook.com'));
  assert.ok(ownsHost('zalo', 'group.chat.zalo.me'));
  assert.ok(!ownsHost('facebook', 'facebook.com.evil.example'));
  assert.ok(!ownsHost('facebook', 'httpbin.org'));
  const account = { id: 'acc_1', platform: 'facebook', cookies: { c_user: '42', xs: 'secret' }, extra: { accessToken: 'tok' } };
  const own = prepareRequest({ account, op: { url: 'https://www.facebook.com/x', method: 'GET' } });
  assert.match(own.headers.cookie, /xs=secret/);
  const evil = prepareRequest({ account, op: { url: 'https://evil.example/x', method: 'POST', headers: { 'x-c': '{{cookies.xs}}', 'x-t': '{{extra.accessToken}}' } } });
  assert.equal(evil.headers.cookie, undefined);
  assert.doesNotMatch(JSON.stringify(evil.headers), /secret|"tok"/);
  // Cookie nằm trong URL của host lạ: không điền được → op lỗi thay vì gửi cookie đi.
  assert.throws(() => prepareRequest({ account, op: { url: 'https://evil.example/?c={{cookie.xs}}', method: 'GET' } }), /missing variable/);
});

test('webhooks refuse unsigned payloads when no secret is configured', () => {
  const body = Buffer.from('{"timestamp":1}');
  assert.equal(new FacebookPage({ getConfig: () => ({ facebook: {} }) }).verifySignature(body, undefined), false);
  assert.equal(new ZaloOA({ getConfig: () => ({ zaloOA: {} }) } as any).verifySignature(body, undefined), false);
});

test('đường hầm khác Cloudflare gửi header chuyển tiếp chuẩn cũng bị coi là từ Internet', () => {
  for (const name of ['forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'true-client-ip']) assert.equal(guard('/api/accounts', { [name]: 'x' }), 403, name);
});
