// API Phase 3: phiên bản prompt, rollback, Playground không gửi gì, regression, chặn đường hầm.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { withTestDb } from './helpers/db.mts';
import { makeEngine, mockModel } from './helpers/fake-reply-engine.mts';
import { AppLifecycle, InfrastructureModule } from '../dist/backend/infrastructure/lifecycle.js';
import { flushTraces, registerPromptOwner } from '../dist/backend/infrastructure/ai-trace/index.js';
import { AiInspectorModule } from '../dist/backend/modules/ai-inspector/ai-inspector.module.js';
import { chatPersonaOwner } from '../dist/backend/modules/chat-hub/domain/reply-preview.mjs';

const SCOPE = 'chat-hub.persona';

async function withApi(fn: (api: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>, port: number) => Promise<void>) {
  class TestApp {}
  Module({ imports: [InfrastructureModule, AiInspectorModule] })(TestApp);
  const app = await NestFactory.create(TestApp, { bodyParser: false, logger: false });
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as AddressInfo).port;
  const lifecycle = app.get(AppLifecycle);
  await lifecycle.startAll();
  try {
    await fn(async (method, path, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/ai-inspector${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }, port);
  } finally { await lifecycle.stopAll(); await app.close(); }
}

test('phiên bản: draft không đổi bot, publish chống ghi đè, rollback tạo bản mới, trace ghi đúng phiên bản', withTestDb(async () => {
  const fake = makeEngine();
  const unbind = registerPromptOwner(chatPersonaOwner(fake.engine, fake.patchConfig));
  const model = mockModel();
  try {
    await withApi(async (api) => {
      const scope = (await api('GET', '/scopes')).body.items[0];
      assert.equal(scope.id, SCOPE);
      let versions = (await api('GET', `/scopes/${SCOPE}/versions`)).body.items;
      assert.deepEqual(versions.map((v: any) => [v.version, v.status, v.content]), [[1, 'published', 'Xưng em.']]);

      const draft = (await api('POST', `/scopes/${SCOPE}/versions`, { content: 'Xưng mình.', changeSummary: 'thử' })).body;
      assert.equal(draft.status, 'draft');
      assert.equal(fake.config.persona, 'Xưng em.', 'draft không đổi bot');
      assert.equal((await api('PUT', `/versions/${draft.id}`, { content: 'x', expectedFingerprint: '0'.repeat(64) })).status, 409);
      assert.equal((await api('POST', `/versions/${draft.id}/publish`, { expectedLiveFingerprint: '0'.repeat(64), expectedFingerprint: draft.fingerprint })).status, 409);
      assert.equal(fake.config.persona, 'Xưng em.');

      assert.equal((await api('POST', `/versions/${draft.id}/publish`, { expectedLiveFingerprint: scope.liveFingerprint, expectedFingerprint: draft.fingerprint })).status, 200);
      assert.equal(fake.config.persona, 'Xưng mình.');
      assert.equal((await api('PUT', `/versions/${draft.id}`, { content: 'sửa', expectedFingerprint: draft.fingerprint })).status, 409, 'đã publish thì bất biến');
      assert.equal((await api('DELETE', `/versions/${draft.id}`)).status, 409);

      await fake.engine.reply('web', 'v', 'Giá cây kim tiền?');
      await flushTraces();
      const trace = (await api('GET', '/traces')).body.items[0];
      assert.equal((await api('GET', `/traces/${trace.id}`)).body.promptVersion?.id, draft.id);

      const live = (await api('GET', '/scopes')).body.items[0];
      const restored = (await api('POST', `/versions/${versions[0].id}/restore`, { expectedLiveFingerprint: live.liveFingerprint })).body;
      assert.deepEqual([restored.version, restored.content, restored.status, fake.config.persona], [3, 'Xưng em.', 'published', 'Xưng em.']);

      fake.patchConfig({ persona: 'Sửa ở trang cấu hình.' });
      versions = (await api('GET', `/scopes/${SCOPE}/versions`)).body.items;
      assert.deepEqual([versions[0].version, versions[0].content], [4, 'Sửa ở trang cấu hình.']);
    });
  } finally { model.restore(); unbind(); }
}));

test('Playground, regression, gợi ý: preview/mock không gọi AI; live tắt mặc định và không gửi/ghi gì', withTestDb(async () => {
  const fake = makeEngine();
  const unbind = registerPromptOwner(chatPersonaOwner(fake.engine, fake.patchConfig));
  const model = mockModel();
  try {
    await withApi(async (api, port) => {
      const preview = await api('POST', '/preview', { scope: SCOPE, draft: { message: 'Giá cây kim tiền?', persona: 'Nháp chưa lưu' } });
      assert.equal(preview.status, 200);
      assert.deepEqual([preview.body.mode, preview.body.response, preview.body.request.vai_tro.split('\n')[0]], ['preview', null, 'Nháp chưa lưu']);

      const source = await api('GET', `/playground/draft?scope=${SCOPE}`);
      assert.equal(source.body.draft.persona, 'Xưng em.');
      const draft = { ...source.body.draft, message: 'Chào shop' };
      const mock = await api('POST', '/playground/run', { draft, mode: 'mock' });
      assert.ok(mock.body.mock && mock.body.response.includes('[MOCK]'));
      assert.equal((await api('POST', '/playground/run', { draft, mode: 'live', confirmLive: true })).status, 403);
      assert.equal(model.calls.length, 0);

      assert.equal((await api('PUT', '/settings', { liveTestEnabled: true })).status, 200);
      assert.equal((await api('POST', '/playground/run', { draft, mode: 'live' })).status, 403, 'thiếu xác nhận');
      const live = await api('POST', '/playground/run', { draft, mode: 'live', confirmLive: true });
      assert.equal(live.body.response, 'Dạ còn ạ');
      assert.equal(model.calls.length, 1, 'chỉ một lần gọi provider giả');
      assert.deepEqual([fake.writes, fake.sent, fake.config.persona], [[], [], 'Xưng em.']);

      assert.equal((await api('POST', '/tests/seed')).body.added, 20);
      assert.equal((await api('POST', '/tests/seed')).body.added, 0);
      const before = model.calls.length;
      const run = (await api('POST', '/tests/run', { scope: SCOPE, mode: 'preview' })).body;
      const byName = Object.fromEntries(run.results.map((r: any) => [r.caseName, r.status]));
      assert.equal(byName['Placeholder chưa thay'], 'FAIL');
      assert.equal(byName['Tool tạo đơn thất bại'], 'BLOCKED');
      assert.equal(byName['AI retry'], 'SKIPPED');
      assert.deepEqual(run.results.filter((r: any) => r.status === 'FAIL').map((r: any) => r.caseName), ['Placeholder chưa thay'], JSON.stringify(run.results.filter((r: any) => r.status === 'FAIL')));
      const mocked = (await api('POST', '/tests/run', { scope: SCOPE, mode: 'mock' })).body;
      assert.ok(mocked.summary.PASS > 0);
      assert.equal(model.calls.length, before, 'preview/mock không gọi AI');
      assert.equal((await api('GET', '/tests/runs')).body.items.length, 2);

      // Test case người dùng lưu: khoá, SĐT bị che trước khi xuống đĩa (cả khi tạo lẫn khi sửa).
      const { id: seededId, ...definition } = (await api('GET', '/tests')).body.items[0];
      const dirty = { ...definition, name: 'Có dữ liệu nhạy cảm', input: { ...definition.input, message: 'Gọi 0987654321, khoá sk-live-AAAA1111BBBB2222' } };
      const created = (await api('POST', '/tests', dirty)).body;
      const updated = (await api('PUT', `/tests/${seededId}`, dirty)).body;
      for (const saved of [created, updated, (await api('GET', '/tests')).body.items]) {
        assert.doesNotMatch(JSON.stringify(saved), /0987654321|sk-live-AAAA/);
      }

      await flushTraces();
      const trace = (await api('GET', '/traces')).body.items[0];
      assert.equal((await api('GET', `/traces/${trace.id}/suggestions`)).status, 200);

      const forwarded = await new Promise<number>((ok, fail) => {
        http.get({ host: '127.0.0.1', port, path: '/api/ai-inspector/scopes', headers: { 'x-forwarded-for': '1.2.3.4' } }, (res) => { res.resume(); ok(res.statusCode!); }).on('error', fail);
      });
      assert.equal(forwarded, 403);
    });
  } finally { model.restore(); unbind(); }
}));
