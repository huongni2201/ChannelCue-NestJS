import http from 'node:http';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const KEY = 'khoa-thu';

test('cửa nhận từ Sheet: sai mã bị chặn, đúng mã ghép được tệp qua đường hầm', withTestDb(async (schema) => {
  const { base, close, output } = await startMainServer(schema, { postSheetSecret: KEY });
  const send = (p: string, body: string, key = KEY) =>
    fetch(base + p, { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4', 'x-post-sheet-secret': key }, body });
  try {
    assert.equal((await send('/webhook/post-sheet', '{"rows":[]}', 'sai')).status, 403);
    assert.equal((await send('/webhook/post-sheet/media?id=drive_1', 'x', '')).status, 403);
    const ok = await send('/webhook/post-sheet', '{"rows":[]}');
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { targets: [], rows: [] });
    const media = '/webhook/post-sheet/media?id=drive_1&rev=1&size=6&type=video%2Fmp4&offset=';
    assert.deepEqual(await (await send(media + 0, 'abc')).json(), { done: false, offset: 3 });
    assert.deepEqual(await (await send(media + 3, 'def')).json(), { done: true, offset: 6 });
    for (const [p, body] of [['/webhook/post-sheet', 'hỏng'], ['/webhook/post-sheet', '{}'], [media.replace('video%2Fmp4', 'image%2Fheif') + 0, 'abc']]) {
      const bad = await send(p, body);
      assert.equal(bad.status, 400, p);
      assert.ok((await bad.json() as { error: string }).error);
    }
    assert.ok(!output().includes(KEY), 'không được ghi khoá vào log');
  } finally {
    await close();
  }
}));

test('mã script chứa khoá: chỉ lấy được trên máy này, không ra đường hầm', withTestDb(async (schema) => {
  const before = process.env.BACKEND_URL;
  process.env.BACKEND_URL = 'https://app.test/bo-qua';
  const { base, close } = await startMainServer(schema, { postSheetSecret: KEY });
  try {
    const url = base + '/chat-hub/api/post-sheet/script';
    assert.equal((await fetch(url, { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 404);
    // Trang web lạ trỏ tên miền về 127.0.0.1 (DNS rebinding) không được lấy khoá.
    const rebind = await new Promise<number>((done, fail) => {
      http.get(url, { headers: { host: 'ke-la.example' } }, (r) => { r.resume(); done(r.statusCode!); }).on('error', fail);
    });
    assert.equal(rebind, 403);
    const res = await fetch(url);
    assert.equal(res.status, 200);
    const body = await res.json() as { script: string; temporary: boolean };
    assert.match(body.script, /const ORIGIN = "https:\/\/app\.test", SECRET = "khoa-thu";/);
    assert.equal(body.temporary, false);
  } finally {
    if (before === undefined) delete process.env.BACKEND_URL; else process.env.BACKEND_URL = before;
    await close();
  }
}));
