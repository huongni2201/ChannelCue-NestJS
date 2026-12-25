// Qua tunnel: đường dẫn thô phải trùng bản đã chuẩn hoá mà guard kiểm.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { denyForwardedRequest } = await import('../dist/backend/modules/social/app.js');

const check = (url: string) => {
  let status = 0;
  const res = { writeHead: (s: number) => { status = s; }, end: () => {} };
  const denied = denyForwardedRequest({ url, method: 'GET', headers: { 'x-forwarded-for': '203.0.113.9' } } as never, res as never);
  return { denied, status };
};

test('đường thô khác bản chuẩn hoá bị từ chối, đường thường vẫn qua', () => {
  for (const url of ['/api/%2e%2e/chat-hub/api/x', '/chat-hub/%2e%2e/api/state', '/webhook/../api/state', '/api\\..\\webhook/x']) {
    assert.equal(check(url).denied, true, url);
  }
  assert.equal(check('/webhook/x/../y').status, 400);
  assert.equal(check('/webhook/telegram?x=%2e%2e').denied, false);
  assert.equal(check('/chat-hub/api/%C4%91%C6%A1n').denied, false);
});
