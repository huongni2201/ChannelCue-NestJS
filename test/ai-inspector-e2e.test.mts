// Đầu-cuối trên server thật (dữ liệu tạm, nhà cung cấp AI giả trên máy): tin khách → AI → trace → API.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const KEY = 'sk-live-E2E0000111122223333';
const PHONE = '0987654321';
const CUSTOMER = 'e2ekhachgia000001';

test('tin web chat tới trace, phiên bản prompt và xoá trace, qua server chính', withTestDb(async (schema) => {
  const received: { path: string; body: Record<string, unknown> }[] = [];
  const provider = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (b) => { raw += b; });
    req.on('end', () => {
      received.push({ path: req.url!, body: JSON.parse(raw || '{}') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'Dạ em chào anh chị ạ' } }], usage: { prompt_tokens: 40, completion_tokens: 8 } }));
    });
  });
  await new Promise<void>((ok) => provider.listen(0, '127.0.0.1', ok));
  const server = await startMainServer(schema, {
    enabled: true, apiBaseUrl: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`, apiKey: KEY, model: 'model-gia', persona: 'Xưng em (giả).',
  });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(server.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, text, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null };
  };
  const inspector = (method: string, path: string, body?: unknown) => call(method, `/api/ai-inspector${path}`, body);
  const waitFor = async <T>(read: () => Promise<T | undefined>) => {
    for (let i = 0; i < 100; i++) { const value = await read(); if (value) return value; await new Promise((ok) => setTimeout(ok, 150)); }
    throw new Error('chờ quá lâu\n' + server.output().slice(-2000));
  };
  try {
    assert.equal((await inspector('PUT', '/settings', { captureLevel: 'redacted' })).status, 200);
    assert.equal((await call('POST', '/chat-hub/web/messages', { code: CUSTOMER, text: `Chào shop, số em ${PHONE}` })).status, 200);
    await waitFor(async () => (await call('GET', `/chat-hub/web/messages?code=${CUSTOMER}&after=0`)).body?.messages?.[0]);
    assert.equal(received.length, 1);

    const summary = await waitFor(async () => (await inspector('GET', '/traces')).body.items.find((t: any) => t.status === 'completed'));
    assert.deepEqual([summary.botId, summary.outcome, summary.callCount, summary.totalTokens, summary.conversationId], ['chat-hub', 'ai', 1, 48, `web:${CUSTOMER}`]);
    assert.ok(summary.outgoingMessageId, 'gắn được tin bot');
    assert.ok(summary.promptVersion, 'gắn được phiên bản prompt');
    assert.equal((await inspector('GET', `/messages/${summary.outgoingMessageId}/traces`)).body.items[0].id, summary.id);
    const trace = (await inspector('GET', `/traces/${summary.id}`)).body;
    const segments = (await inspector('GET', `/calls/${trace.calls[0].id}/segments`)).body.items;
    assert.ok(segments.some((s: any) => s.category === 'persona' && s.content.includes('Xưng em')));
    const exported = (await inspector('GET', `/traces/${summary.id}/export`)).text;
    assert.ok(!exported.includes(KEY) && !exported.includes(PHONE), 'export không lộ khoá hay SĐT');
    assert.ok(String(received[0].body.cau).includes(PHONE), 'nhà cung cấp vẫn nhận nguyên tin');

    const scopes = (await inspector('GET', '/scopes')).body.items;
    assert.deepEqual(scopes.map((s: any) => s.id).sort(), ['chat-hub.persona', 'social.chatbot-persona', 'social.outreach-prompt']);
    for (const scope of scopes) {
      const preview = await inspector('POST', '/preview', { scope: scope.id, draft: { message: 'Cho em hỏi giá' } });
      assert.equal(preview.status, 200, `${scope.id}: ${preview.text}`);
      assert.ok(preview.body.segments.length > 0);
      const source = (await inspector('GET', `/playground/draft?scope=${scope.id}`)).body.draft;
      assert.equal((await inspector('POST', '/playground/run', { draft: { ...source, message: 'thử' }, mode: 'mock' })).status, 200, scope.id);
      const draft = (await inspector('POST', `/scopes/${scope.id}/versions`, { content: `Bản thử ${scope.id}`, changeSummary: 'e2e' })).body;
      const published = await inspector('POST', `/versions/${draft.id}/publish`, { expectedLiveFingerprint: scope.liveFingerprint, expectedFingerprint: draft.fingerprint });
      assert.equal(published.status, 200, `${scope.id}: ${published.text}`);
    }
    assert.equal(received.length, 1, 'preview, mock và publish không gọi AI');
    assert.equal((await call('GET', '/chat-hub/api/status')).body.config.persona, 'Bản thử chat-hub.persona');
    assert.deepEqual((await inspector('GET', '/scopes')).body.items.map((s: any) => s.liveContent).sort(), ['Bản thử chat-hub.persona', 'Bản thử social.chatbot-persona', 'Bản thử social.outreach-prompt']);

    for (const path of ['/api/ai-inspector/traces', '/api/ai-inspector/scopes']) {
      assert.equal((await call('GET', path, undefined, { 'x-forwarded-for': '1.2.3.4' })).status, 403, path);
    }

    const messages = () => call('GET', `/chat-hub/api/inbox/messages?key=${encodeURIComponent(`web:${CUSTOMER}`)}`);
    const before = (await messages()).body.messages.length;
    assert.ok(before >= 2);
    assert.equal((await inspector('DELETE', `/traces/${summary.id}`)).status, 200);
    assert.equal((await messages()).body.messages.length, before, 'xoá trace không xoá tin');
  } finally {
    await server.close();
    provider.closeAllConnections();
    provider.close();
  }
}));
