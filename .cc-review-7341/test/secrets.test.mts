import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-secrets-test-${process.pid}`);
process.env.CHANNELCUE_SECRET_KEY = 'khoa-test';
const { initDb, closeDb, query } = await import('../dist/backend/infrastructure/db.js');
const store = await import('../dist/backend/infrastructure/store.js');
const box = await import('../dist/backend/infrastructure/secret-box.js');
const { redactHeaders } = await import('../dist/backend/modules/social/platforms/executor.js');

const SECRET = 'gia-tri-cookie-rat-bi-mat';
const account = () => ({ id: 'acc_0000000000000001', platform: 'facebook', label: 'A', cookies: { xs: SECRET } });
const storedAccounts = async () => (await query("SELECT payload FROM cc_state WHERE section='accounts'")).rows.map((r) => String(r.payload)).join('\n');

test('cookie tài khoản nằm trong DB ở dạng mã hoá, đọc lại vẫn đúng', withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts = [account()];
  await store.saveDbNow();
  assert.ok(!(await storedAccounts()).includes(SECRET));
  await store.initializeStore();
  assert.deepEqual(store.getDb().accounts[0].cookies, { xs: SECRET });
}));

test('dữ liệu cũ dạng chữ thường được mã hoá lúc khởi động và không còn sót trong tệp', withTestDb(async (file) => {
  await store.initializeStore();
  await query("INSERT OR REPLACE INTO cc_state(section,slot,payload) VALUES('accounts',-1,'{\"array\":true}'),('accounts',0,$1)", [JSON.stringify(account())]);
  await query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify({ id: 'r1', request: { headers: { cookie: `xs=${SECRET}`, accept: 'a' } }, response: { headers: { 'set-cookie': [`xs=${SECRET}`] } } })]);
  await store.initializeStore();
  assert.deepEqual(store.getDb().accounts[0].cookies, { xs: SECRET });
  const run = String((await query('SELECT payload FROM cc_runs')).rows[0].payload);
  assert.ok(!run.includes(SECRET) && run.includes('accept'));
  await closeDb();
  for (const f of [file, `${file}-wal`]) if (fs.existsSync(f)) assert.ok(!fs.readFileSync(f).includes(SECRET), f);
  await initDb({ file });
}));

test('sai khoá (chép sang máy khác): báo cần dán lại, không ghi đè cookie đã mã hoá', withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts = [account()];
  await store.saveDbNow();
  process.env.CHANNELCUE_SECRET_KEY = 'khoa-may-khac';
  try {
    await store.initializeStore();
    const locked = store.getDb().accounts[0];
    assert.deepEqual(locked.cookies, {});
    assert.match(String(locked.statusText), /dán lại cookie/i);
    await store.saveDbNow();
  } finally { process.env.CHANNELCUE_SECRET_KEY = 'khoa-test'; }
  await store.initializeStore();
  assert.deepEqual(store.getDb().accounts[0].cookies, { xs: SECRET });
}));

test('tệp phiên mã hoá: đọc lại được, tệp cũ chữ thường được mã hoá lại', () => {
  const file = path.join(os.tmpdir(), `cc-phien-${process.pid}.json`);
  try {
    box.writeSealedJson(file, { cookie: SECRET });
    assert.ok(!fs.readFileSync(file, 'utf8').includes(SECRET));
    assert.deepEqual(box.readSealedJson(file), { cookie: SECRET });
    fs.writeFileSync(file, JSON.stringify({ cookie: SECRET }));
    assert.deepEqual(box.readSealedJson(file), { cookie: SECRET });
    assert.ok(!fs.readFileSync(file, 'utf8').includes(SECRET));
  } finally { fs.rmSync(file, { force: true }); }
});

test('lịch sử chạy không giữ cookie hay token trong header', () => {
  assert.deepEqual(redactHeaders({ cookie: 'a=1', Authorization: 'Bearer x', 'set-cookie': ['a=1'], accept: 'b' }), { cookie: '***', Authorization: '***', 'set-cookie': '***', accept: 'b' });
});

test('không đặt biến môi trường: khoá được tạo cạnh DB và (Windows) bọc bằng DPAPI', withTestDb(async (file) => {
  delete process.env.CHANNELCUE_SECRET_KEY;
  try {
    const sealed = box.seal(SECRET);
    assert.equal(box.unseal(sealed), SECRET);
    if (process.platform === 'win32') {
      const keyFile = path.join(path.dirname(file), 'secret.key');
      assert.ok(Buffer.from(fs.readFileSync(keyFile, 'utf8'), 'base64').length > 100, 'khoá phải ở dạng DPAPI, không phải 32 byte thô');
    }
  } finally { process.env.CHANNELCUE_SECRET_KEY = 'khoa-test'; }
}));
