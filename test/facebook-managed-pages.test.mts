// Danh sách Trang đọc từ bộ chuyển trang cá nhân trong HTML của Facebook (mẫu giả, đúng cấu trúc thật).
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-fb-pages-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { http } = await import('../dist/backend/infrastructure/http.js');
const { listDestinations } = await import('../dist/backend/modules/social/accounts/accounts.js');

const withPage = (html: string, fn: (account: any) => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const real = http.request;
  const account: any = { id: 'a1', platform: 'facebook', label: 'Facebook 1', cookies: { c_user: '100', xs: 'x' } };
  store.getDb().accounts = [account];
  http.request = (async () => ({ status: 200, headers: {}, data: html })) as never;
  try { await fn(account); } finally { http.request = real; await store.flushDb(); }
});

const node = (keys: string, id: string, name: string) => `{"profile":{${keys}"id":"${id}","name":"${name}","profile_picture":{"uri":"p${id}"}}}`;
const switcher = (nodes: string) => `{"profile_switcher_eligible_profiles":{"nodes":[${nodes}]}}`;

for (const [label, keys] of [
  ['cấu trúc mới', '"can_manage_classic_page_in_pages_tab":false,"delegate_page_id":"9",'],
  ['cấu trúc cũ', '"is_profile_plus":true,'],
]) {
  test(`${label}: đọc đủ 2 Trang`, withPage(switcher(`${node(keys, '201', 'Trang A')},${node(keys, '202', 'Trang B')}`), async () => {
    const out = await listDestinations('a1');
    assert.deepEqual(out.pages.map((p: any) => [p.id, p.name, p.picture]), [['201', 'Trang A', 'p201'], ['202', 'Trang B', 'p202']]);
  }));
}

test('Facebook báo có Trang mà không đọc được: báo lỗi, giữ danh sách cũ', withPage(
  '{"profile_switcher_eligible_profiles":{"count":2,"nodes":[{"profile":{"id":"201"}}]}}',
  async (account) => {
    account.pagesCache = { profile: null, pages: [{ id: '201', name: 'Trang A' }], at: '2026-01-01T00:00:00.000Z' };
    const out = await listDestinations('a1');
    assert.match(out.errors[0], /không đọc được danh sách Trang/);
    assert.equal(account.pagesCache.pages.length, 1);
  },
));
