// API /api/ai-inspector: kiểu trả về, lọc/phân trang, export, xoá, đầu vào sai, chỉ phục vụ trên máy này.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';
import { AppLifecycle, InfrastructureModule } from '../dist/backend/infrastructure/lifecycle.js';
import { flushTraces, linkMessage, recordCall, startAiTrace, stopAiTrace, updateSettings, withTrace } from '../dist/backend/infrastructure/ai-trace/index.js';
import { AiInspectorModule } from '../dist/backend/modules/ai-inspector/ai-inspector.module.js';

const SECRET = 'sk-live-ZZZZ1111222233334444';
const PHONE = '0987654321';

const record = (who: string, model: string, fail = false) => withTrace(
  { botId: who, source: who, executionType: 'reply', conversationId: `web:${who}` },
  async () => {
    await recordCall({
      purpose: 'reply', provider: 'RevidAPI', model, captureBoundary: 'openai-chat-body',
      request: () => ({ messages: [{ role: 'user', content: `Số ${PHONE}, khoá ${SECRET}, đơn 100% cotton` }], headers: { Authorization: `Bearer ${SECRET}` } }),
      segments: () => [{ category: 'user_message', role: 'user', sourceType: 'msg', content: `Số ${PHONE}, khoá ${SECRET}` }],
      describe: () => ({ response: { echo: SECRET }, parsed: `Dạ số ${PHONE} ạ`, finishReason: 'stop', error: fail ? `401 khoá ${SECRET}` : null }),
    }, async () => 1);
    linkMessage('outgoing', who === 'chat-hub' ? 41 : 42, `Đã nhận số ${PHONE}`);
  },
);

const rawStatus = (port: number, path: string, headers: Record<string, string> = {}) => new Promise<number>((ok, fail) => {
  http.get({ host: '127.0.0.1', port, path, headers }, (res) => { res.resume(); ok(res.statusCode!); }).on('error', fail);
});

test('API: cài đặt, danh sách, chi tiết, export, xoá; không lộ bí mật', withTestDb(async () => {
  // Bộ bóc kiểu của Node không nhận cú pháp decorator nên gọi như hàm.
  class TestApp {}
  Module({ imports: [InfrastructureModule, AiInspectorModule] })(TestApp);
  const app = await NestFactory.create(TestApp, { bodyParser: false, logger: false });
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as AddressInfo).port;
  const lifecycle = app.get(AppLifecycle);
  await lifecycle.startAll();
  const seen: string[] = [];
  const api = async (method: string, path: string, payload?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/ai-inspector${path}`, { method, body: payload === undefined ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload) });
    const text = await response.text();
    seen.push(text);
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  };
  try {
    assert.deepEqual(lifecycle.status(), {}, 'không thêm module vào /api/health apps');
    const settings = await api('GET', '/settings');
    assert.equal(settings.body.settings.captureLevel, 'metadata');
    assert.equal(settings.body.traceCount, 0);
    assert.equal(settings.headers.get('cache-control'), 'no-store');

    const updated = await api('PUT', '/settings', { captureLevel: 'redacted', tokenBudget: 1, externalStaleMinutes: 5 });
    assert.equal(updated.status, 200);
    assert.deepEqual([updated.body.settings.captureLevel, updated.body.settings.retentionDays, updated.body.settings.tokenBudget], ['redacted', 7, 1]);
    for (const bad of [{ captureLevel: 'full' }, { retentionDays: 0 }, { unknownKey: 1 }, '{oops']) {
      const res = await api('PUT', '/settings', bad);
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(typeof res.body.error, 'string');
      assert.deepEqual(Object.keys(res.body), ['error']);
    }
    assert.equal((await api('PUT', '/settings', 'x'.repeat(40_000))).status, 413);

    await record('chat-hub', 'm1');
    await record('social-agent', 'm2', true);
    await flushTraces();

    const list = await api('GET', '/traces?page=1&pageSize=1');
    assert.equal(list.body.total, 2);
    assert.equal(list.body.items.length, 1);
    assert.ok(!('calls' in list.body.items[0]) && !('finalMessage' in list.body.items[0]));
    const count = async (query: string) => (await api('GET', `/traces?${query}`)).body.total;
    assert.equal(await count('botId=chat-hub'), 1);
    assert.equal(await count('model=m2&provider=RevidAPI'), 1);
    assert.equal(await count('status=failed'), 1);
    assert.equal(await count('conversationId=web%3Achat-hub'), 1);
    assert.equal(await count('hasWarnings=1'), 2);
    assert.equal(await count('hasRetry=1'), 0);
    assert.equal(await count('search=da%20nhan'), 2);
    assert.equal(await count('search=%25'), 0);
    assert.equal(await count('botId=&from=0'), 2);
    assert.equal((await api('GET', '/traces?pageSize=1000')).status, 400);
    assert.equal((await api('GET', '/traces?status=x')).status, 400);

    const stats = (await api('GET', '/stats')).body;
    assert.deepEqual([stats.traces, stats.calls, stats.errorRate, stats.p95LatencyMs, stats.estimatedCost, stats.currency], [2, 2, 0.5, null, null, null]);
    assert.ok(stats.totalTokens > 0 && stats.storageBytes > 0);
    assert.equal(stats.tokensByCategory[0].category, 'user_message');
    assert.deepEqual((await api('GET', '/stats?botId=nobody')).body.totalTokens, null);
    assert.deepEqual((await api('GET', '/facets')).body, { bots: ['chat-hub', 'social-agent'], providers: ['RevidAPI'], models: ['m1', 'm2'] });

    const message = (await api('GET', '/messages/41/traces?conversationId=web%3Achat-hub')).body;
    assert.equal(message.items.length, 1);
    assert.equal(message.captureLevel, 'redacted');
    assert.equal((await api('GET', '/messages/999/traces')).body.items.length, 0);
    assert.equal((await api('GET', '/messages/abc/traces')).status, 400);

    const id = message.items[0].id;
    const detail = (await api('GET', `/traces/${id}`)).body;
    assert.equal(detail.calls.length, 1);
    assert.ok(detail.diagnostics.some((d: { ruleId: string }) => d.ruleId === 'PROMPT_013'));
    assert.match(detail.finalMessage, /\[SĐT\]/);
    const callId = detail.calls[0].id;
    assert.equal((await api('GET', `/traces/${id}/calls`)).body.items[0].id, callId);
    const call = (await api('GET', `/calls/${callId}`)).body;
    assert.equal(call.segments.length, 1);
    assert.equal(call.segments[0].included, true);
    assert.equal(call.request.headers.Authorization, '[đã ẩn]');
    assert.equal((await api('GET', `/calls/${callId}/segments`)).body.items.length, 1);
    assert.equal((await api('GET', `/calls/${callId}/request`)).body.captureBoundary, 'openai-chat-body');
    const response = (await api('GET', `/calls/${callId}/response`)).body;
    assert.equal(response.response.finishReason, 'stop');
    assert.match(response.finalMessage, /Đã nhận/);

    const exported = await api('GET', `/traces/${id}/export`);
    assert.match(exported.headers.get('content-disposition')!, /attachment/);
    assert.equal(exported.body.calls[0].segments.length, 1);
    await api('GET', '/traces?status=failed');

    const all = seen.join('\n');
    for (const secret of [SECRET, PHONE]) assert.ok(!all.includes(secret), secret);

    for (const path of ['/traces/trc_0000000000000000', '/traces/abc', '/calls/call_0000000000000000', '/calls/call_0000000000000000/segments', '/traces/trc_0000000000000000/export']) {
      const res = await api('GET', path);
      assert.equal(res.status, 404, path);
      assert.equal(typeof res.body.error, 'string');
    }

    for (const headers of [{ 'x-forwarded-for': '1.2.3.4' }, { 'cf-connecting-ip': '1.2.3.4' }, { host: 'evil.example' }]) {
      assert.equal(await rawStatus(port, '/api/ai-inspector/traces', headers), 403, JSON.stringify(headers));
    }

    assert.equal((await api('DELETE', '/traces?before=9999999999999')).status, 400);
    assert.equal((await api('DELETE', '/traces?confirm=1')).status, 400);
    assert.deepEqual((await api('DELETE', `/traces/${id}`)).body, { ok: true });
    assert.equal((await api('DELETE', `/traces/${id}`)).status, 404);
    assert.equal((await api('GET', `/calls/${callId}`)).status, 404);
    assert.deepEqual((await api('DELETE', '/traces?before=9999999999999&confirm=1')).body, { deleted: 1 });
  } finally {
    await lifecycle.stopAll();
    await app.close();
  }
}));

test('server thật: đọc được trên máy này, mọi đường qua đường hầm bị chặn kể cả đường dẫn lách', withTestDb(async () => {
  await startAiTrace();
  await updateSettings({ captureLevel: 'redacted' });
  await record('chat-hub', 'm1');
  await stopAiTrace();
  const { base, port, close } = await startMainServer();
  try {
    const list = await (await fetch(`${base}/api/ai-inspector/traces`)).json();
    assert.equal(list.total, 1);
    const saved = await fetch(`${base}/api/ai-inspector/settings`, { method: 'PUT', body: JSON.stringify({ captureLevel: 'off' }) });
    assert.equal((await saved.json()).settings.captureLevel, 'off');
    assert.deepEqual((await (await fetch(`${base}/api/health`)).json()).apps, { 'chat-hub': { ok: true }, 'video-studio': { ok: true }, 'content-review': { ok: true } });
    const foreign = await fetch(`${base}/api/ai-inspector/traces?before=9999999999999&confirm=1`, { method: 'DELETE', headers: { origin: 'http://evil.example' } });
    assert.equal(foreign.status, 403);
    const tunnel = { 'x-forwarded-for': '1.2.3.4' };
    const id = list.items[0].id;
    for (const path of ['/api/ai-inspector/traces', `/api/ai-inspector/traces/${id}`, '/api/ai-inspector/settings',
      // `..\` làm cổng chung tưởng là /chat-hub trong khi Nest vẫn khớp route traces/:id.
      '/api/ai-inspector/traces/..\\..\\..\\..\\chat-hub', '/api/ai-inspector/traces/..\\..\\..\\..\\chat-hub/export']) {
      assert.equal(await rawStatus(port, path, tunnel), 403, path);
    }
  } finally {
    await close();
  }
}));
