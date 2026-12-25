import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

// Webhook công khai: sai khoá thì từ chối trước khi đọc body; sai nhiều lần thì chặn theo IP.
const { WebhooksController } = await import('../dist/backend/modules/chat-hub/http/controllers/webhooks.controller.mjs');
const { RequestContext } = await import('../dist/backend/modules/chat-hub/http/context.mjs');
const { buildSheetScript } = await import('../dist/backend/modules/chat-hub/lib/sheet-script.mjs');

const sheet = { code: 'khoa-dung', kind: 'products', key: 'a'.repeat(24) + '#0', csv: 'ma,ten\n1,a' };

function setup() {
  const imported: string[] = [];
  const controller = new WebhooksController({
    config: { get: () => ({ sheetSecret: 'khoa-dung', woocommerce: { secret: 'w' } }) }, reportError: () => {},
    erp: { importCsv: async (csv: string) => { imported.push(csv); return 1; } }, db: { exec: async () => {} },
    facebookPage: { verifySignature: () => false }, zaloOA: { verifySignature: () => false },
  } as never);
  const call = async (method: string, headers: Record<string, string>, body = JSON.stringify(sheet), ip = '1.1.1.1') => {
    let read = false;
    const req = Object.assign(new Readable({ read() { read = true; this.push(body); this.push(null); } }), { method: 'POST', url: '/webhook/x', headers, socket: { remoteAddress: ip } });
    let status = 0;
    const res = { writeHead: (code: number) => { status = code; }, end: () => {} };
    const handler = (controller as never as Record<string, (req: unknown, res: unknown) => Promise<void>>)[method];
    await handler.call(controller, req, res);
    return { status, read };
  };
  return { call, imported };
}

test('Google Sheet: khoá ở header sai → 403 mà không đọc body; đúng → nhập', async () => {
  const { call, imported } = setup();
  assert.deepEqual(await call('postWebhookGoogleSheet', { 'x-sheet-secret': 'sai' }), { status: 403, read: false });
  assert.deepEqual(await call('postWebhookGoogleSheet', { 'x-sheet-secret': 'khoa-dung' }, JSON.stringify({ ...sheet, code: undefined })), { status: 200, read: true });
  assert.equal(imported.length, 1);
  assert.match(buildSheetScript('https://x/webhook/google-sheet', 's', 'products'), /"x-sheet-secret": SECRET/);
});

test('Google Sheet script cũ (khoá trong body) vẫn chạy, nhưng body lớn bị từ chối trước khi đọc', async () => {
  const { call, imported } = setup();
  assert.deepEqual(await call('postWebhookGoogleSheet', {}), { status: 200, read: true });
  assert.deepEqual(await call('postWebhookGoogleSheet', { 'content-length': String(6e6) }), { status: 413, read: false });
  assert.equal(imported.length, 1);
});

test('webhook: một IP sai khoá quá 20 lần trong một phút bị chặn trước khi đọc body, IP khác không bị', async () => {
  const { call } = setup();
  const wrong = JSON.stringify({ ...sheet, code: 'sai' });
  for (let i = 0; i < 20; i++) assert.equal((await call('postWebhookGoogleSheet', {}, wrong)).status, 403);
  for (const method of ['postWebhookGoogleSheet', 'anyWebhookFacebook', 'anyWebhookZaloOa', 'postWebhookWoocommerce']) {
    assert.deepEqual(await call(method, {}, wrong), { status: 429, read: false }, method);
  }
  assert.equal((await call('postWebhookGoogleSheet', {}, JSON.stringify(sheet), '2.2.2.2')).status, 200);
  assert.equal((await call('postWebhookGoogleSheet', { 'x-sheet-secret': 'khoa-dung' })).status, 200);   // đúng khoá ở header không bị chặn
});

for (const method of ['anyWebhookFacebook', 'anyWebhookZaloOa', 'postWebhookWoocommerce']) {
  test(`${method}: chữ ký sai cũng được tính vào hạn chặn`, async () => {
    const { call } = setup();
    for (let i = 0; i < 20; i++) assert.equal((await call(method, {}, '{}')).status, 403);
    assert.deepEqual(await call(method, {}, '{}'), { status: 429, read: false });
  });
}
