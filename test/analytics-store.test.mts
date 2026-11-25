import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { withTestDb } from './helpers/db.mts';

test('bốn bảng analytics tồn tại và khoá chính chống trùng', withTestDb(async () => {
  const { rows } = await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name LIKE 'an\\_%'`);
  assert.deepEqual(rows.map((r) => r.table_name).sort(), ['an_breakdown', 'an_daily', 'an_import', 'an_post_snapshot']);

  const ins = () => query(`INSERT INTO an_daily(platform, account, day, metric, value) VALUES('tiktok','acc1','2026-11-07','views',200)`);
  await ins();
  await assert.rejects(ins(), (e: { code?: string }) => e.code === '23505');
}));

// ---- Task 3: lưu và đọc ----
import { readdirSync, readFileSync } from 'node:fs';
import { parseTikTokFiles } from '../dist/backend/modules/social/analytics/tiktok-parse.js';
import { saveBundle, recordFailure, getSummary } from '../dist/backend/modules/social/analytics/store.js';

const EXPORTED = new Date(2026, 10, 25);
const bundle = () => parseTikTokFiles(
  readdirSync(new URL('./fixtures/tiktok/en/', import.meta.url)).map((name) => ({ name, data: readFileSync(new URL(`./fixtures/tiktok/en/${name}`, import.meta.url)) })),
  EXPORTED);
const count = async (table: string) => Number((await query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);

test('saveBundle rồi getSummary(0) trả đủ 60 ngày, 7 bài, khán giả và giờ online', withTestDb(async () => {
  const { rows } = await saveBundle('tiktok', 'acc1', bundle(), { fileName: 'Overview.zip' });
  assert.ok(rows > 100);
  const s = await getSummary('tiktok', 'acc1', 0);
  assert.equal(s.days.length, 60);
  assert.equal(s.days.find((d) => d.day === '2026-11-07')?.views, 200);
  assert.equal(s.days.find((d) => d.day === '2026-09-26')?.followers, undefined);
  assert.equal(s.posts.length, 7);
  assert.equal(s.posts[0].views, 328);
  assert.equal(s.posts[0].postedOn, '2026-11-04');
  assert.equal(s.territory.find((t) => t.key === 'VN')?.value, 0.182);
  assert.ok(s.gender.length >= 2);
  assert.ok(s.activity.some((a) => a.day === '2026-11-18' && a.hour === 0));
  assert.ok(s.updatedAt);
  assert.equal(s.lastImport?.ok, true);
}));

test('lưu hai lần cùng bundle không nhân đôi; giá trị mới ghi đè', withTestDb(async () => {
  const b = bundle();
  await saveBundle('tiktok', 'acc1', b, { fileName: 'a' });
  const before = [await count('an_daily'), await count('an_post_snapshot'), await count('an_breakdown')];
  await saveBundle('tiktok', 'acc1', b, { fileName: 'b' });
  assert.deepEqual([await count('an_daily'), await count('an_post_snapshot'), await count('an_breakdown')], before);

  const b2 = bundle();
  b2.daily.find((d) => d.day === '2026-11-07' && d.metric === 'views')!.value = 999;
  await saveBundle('tiktok', 'acc1', b2, { fileName: 'c' });
  assert.equal((await getSummary('tiktok', 'acc1', 0)).days.find((d) => d.day === '2026-11-07')?.views, 999);
}));

test('bundle có khoá trùng trong cùng lần lưu vẫn lưu được', withTestDb(async () => {
  const b = bundle();
  b.daily.push({ ...b.daily[0] });
  b.posts.push({ ...b.posts[0] });
  await saveBundle('tiktok', 'acc1', b, { fileName: 'dup' });
  assert.equal((await getSummary('tiktok', 'acc1', 0)).posts.length, 7);
}));

test('getSummary(28) lấy 28 ngày gần nhất tính từ ngày dữ liệu mới nhất; tài khoản khác không lẫn', withTestDb(async () => {
  await saveBundle('tiktok', 'acc1', bundle(), { fileName: 'a' });
  const s = await getSummary('tiktok', 'acc1', 28);
  assert.equal(s.days.length, 28);
  assert.equal(s.days.at(-1)?.day, '2026-11-24');
  assert.equal(s.days[0].day, '2026-10-28');
  const other = await getSummary('tiktok', 'acc2', 28);
  assert.deepEqual([other.days, other.posts, other.updatedAt, other.lastImport], [[], [], null, null]);
}));

test('recordFailure ghi lỗi vào lastImport và không đổi updatedAt', withTestDb(async () => {
  await recordFailure('tiktok', 'acc1', 'Chưa đăng nhập TikTok');
  const s = await getSummary('tiktok', 'acc1', 0);
  assert.equal(s.lastImport?.ok, false);
  assert.equal(s.lastImport?.error, 'Chưa đăng nhập TikTok');
  assert.equal(s.updatedAt, null);
}));

test('getSummary chỉ trả các bài của lần chụp mới nhất, không lẫn số cũ đã đóng băng', withTestDb(async () => {
  const first = bundle();
  await saveBundle('tiktok', 'acc1', first, { fileName: 'a' });
  const later = bundle();
  later.posts = later.posts.slice(0, 3).map((p) => ({ ...p, takenOn: '2026-12-01', views: p.views + 1 }));
  await saveBundle('tiktok', 'acc1', later, { fileName: 'b' });
  const s = await getSummary('tiktok', 'acc1', 0);
  assert.equal(s.posts.length, 3);
  assert.equal(s.posts[0].views, 329);
}));

test('lastImport lấy lần mới nhất, updatedAt lấy lần ok mới nhất', withTestDb(async () => {
  await saveBundle('tiktok', 'acc1', bundle(), { fileName: 'a' });
  await recordFailure('tiktok', 'acc1', 'lỗi sau');
  const s = await getSummary('tiktok', 'acc1', 0);
  assert.equal(s.lastImport?.ok, false);
  assert.ok(s.updatedAt);
}));
