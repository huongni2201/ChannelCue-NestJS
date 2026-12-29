// Thao tác đã chạy xong mà ghi đĩa lỗi: phải nói rõ là đã làm, để người dùng không bấm lại.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-router-save-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { query } = await import('../dist/backend/infrastructure/db.js');
const { dispatch, route } = await import('../dist/backend/modules/social/http/router.js');
await import('../dist/backend/modules/social/http/routes/leads.js');

const withServer = (fn: (call: (method: string, url: string, body?: object) => Promise<{ status: number; body: any }>) => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (!dispatch(req, res, url.pathname, url)) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as { port: number };
  try {
    await fn(async (method, url, body) => {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, body: body && JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    });
  } finally { server.close(); await store.flushDb(); }
});

let ran = 0;
route('POST', /^\/api\/test-save$/, () => { ran++; store.getDb().settings.testMark = ran; store.saveDb(); return { ok: true }; });

test('ghi đĩa lỗi sau khi thao tác xong: báo 500 "đã thực hiện", lần ghi sau vẫn lưu được', withServer(async (call) => {
  await store.flushDb();
  await query('PRAGMA query_only = ON');
  try {
    const res = await call('POST', '/api/test-save');
    assert.equal(ran, 1);
    assert.equal(res.status, 500);
    assert.match(res.body.error, /đã thực hiện.*đừng bấm lại/i);
  } finally { await query('PRAGMA query_only = OFF'); }
  assert.equal((await call('POST', '/api/test-save')).status, 200);
}));

test('sửa tin chăm khách qua API: không đổi được trạng thái duyệt', withServer(async (call) => {
  const d = store.getDb();
  d.outreach = { items: [{ id: 'dm_1', status: 'failed', maybeSent: true, text: 'cũ', accountId: 'a' }] } as never;
  const res = await call('PATCH', '/api/outreach/dm_1', { text: 'mới', status: 'approved' });
  assert.equal(res.status, 200);
  assert.deepEqual([d.outreach.items[0].text, d.outreach.items[0].status], ['mới', 'failed']);
}));
