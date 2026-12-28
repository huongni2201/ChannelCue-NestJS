import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-sheet-posts-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { parseSheetTime, sheetTargets, syncSheetRows } = await import('../dist/backend/modules/social/social/sheet-posts.js');
const { appendSheetChunk, sheetMediaName } = await import('../dist/backend/modules/social/social/sheet-media.js');
const { updatePost, deletePost } = await import('../dist/backend/modules/social/social/posts.js');

const now = Date.UTC(2026, 11, 24);
const posts = () => (store.getDb() as any).posts || [];
const row = (patch: Record<string, unknown> = {}) => ({
  id: 'r1', status: 'approved', rev: 'v1', at: '28/12/2026 19:00', content: 'Chào', targets: ['Trang · Tour Việt'], files: [], ...patch,
});
const account = (id: string, label: string, pageId: string) => ({
  id, platform: 'facebook', label,
  pagesCache: { profile: { id: 'u' + id, name: label }, pages: [{ id: pageId, name: 'Tour Việt' }] },
  groupsCache: { groups: id === 'a1' ? [{ id: '20', name: 'Phượt' }] : [] },
}) as any;

const sheetTest = (name: string, fn: () => Promise<void>) => test(name, withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().accounts.push(account('a1', 'Nick 1', '10'));
    await fn();
  } finally {
    await store.flushDb();
  }
}));

test('giờ Việt Nam', () => {
  assert.equal(parseSheetTime('28/12/2026 19:00'), '2026-12-28T12:00:00.000Z');
  assert.equal(parseSheetTime('2026-12-28T12:00:00Z'), '2026-12-28T12:00:00.000Z');
  for (const bad of ['', '32/13/2026 10:00', '31/02/2027 10:00', '28/12/2026 25:00', 'mai']) assert.equal(parseSheetTime(bad), null, bad);
});

sheetTest('nơi đăng lấy từ cache', async () => {
  assert.deepEqual(sheetTargets().map((t) => t.label), ['Trang cá nhân · Nick 1', 'Trang · Tour Việt', 'Nhóm · Phượt']);
  assert.deepEqual(sheetTargets()[0].target, { accountId: 'a1', type: 'profile', targetId: '', targetName: 'Nick 1' });
});

sheetTest('nơi đăng trùng tên thì phân biệt được', async () => {
  store.getDb().accounts.push(account('a2', 'Nick 2', '11'));
  const labels = sheetTargets().map((t) => t.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.includes('Trang · Tour Việt (Nick 2)'));
});

sheetTest('dòng duyệt gửi hai lần chỉ có một bài', async () => {
  const first = await syncSheetRows([row()], now), second = await syncSheetRows([row()], now);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].status, 'scheduled');
  assert.equal(posts()[0].source, 'sheet');
  assert.equal(first.rows[0].result, 'Đã hẹn 28/12 19:00');
  assert.deepEqual(second.rows, first.rows);
});

sheetTest('nhap không tạo bài', async () => {
  const { rows } = await syncSheetRows([row({ status: 'draft' })], now);
  assert.equal(posts().length, 0);
  assert.equal(rows[0].result, '');
});

sheetTest('dòng gọn chưa nối thì đòi gửi đủ', async () => {
  const { rows } = await syncSheetRows([{ id: 'r1', status: 'approved', rev: 'v1' }], now);
  assert.equal(rows[0].full, true);
});

sheetTest('thiếu video thì chưa tạo bài, đủ video thì tạo', async () => {
  const files = [{ id: 'drive_1', rev: '1', size: 10, type: 'video/mp4', name: 'a.mp4' }];
  appendSheetChunk(files[0], 0, Buffer.alloc(4));
  const wait = await syncSheetRows([row({ files })], now);
  assert.deepEqual(wait.rows[0], { id: 'r1', result: 'Đang tải 40%', need: [{ fileId: 'drive_1', offset: 4 }] });
  assert.equal(posts().length, 0);
  appendSheetChunk(files[0], 4, Buffer.alloc(6));
  await syncSheetRows([row({ files })], now);
  assert.equal(posts()[0].format, 'video');
  assert.equal(posts()[0].media[0].url, '/media/' + sheetMediaName(files[0]));
});

sheetTest('huỷ trước giờ đăng thì bài về nháp; duyệt lại bản mới thì hẹn lại đúng bài đó', async () => {
  await syncSheetRows([row()], now);
  assert.equal((await syncSheetRows([row({ status: 'cancelled' })], now)).rows[0].result, 'Đã huỷ');
  assert.equal(posts()[0].status, 'draft');
  await syncSheetRows([row({ rev: 'v2', content: 'Mới' })], now);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].content, 'Mới');
  assert.equal(posts()[0].status, 'scheduled');
});

sheetTest('chủ đưa bài về nháp trong app: lượt sau không tự hẹn lại', async () => {
  await syncSheetRows([row()], now);
  updatePost(posts()[0].id, { status: 'draft' });
  assert.equal((await syncSheetRows([row()], now)).rows[0].result, 'Đang giữ trong app');
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('bài bị xoá trong app: không tạo lại, kể cả khi dòng đổi', async () => {
  await syncSheetRows([row()], now);
  deletePost(posts()[0].id);
  assert.match((await syncSheetRows([row({ rev: 'v2' })], now)).rows[0].result, /^Lỗi: Bài đã bị xoá trong app/);
  assert.equal(posts().length, 0);
});

sheetTest('bài đã đăng: sửa dòng không đổi bài', async () => {
  await syncSheetRows([row()], now);
  Object.assign(posts()[0], { status: 'published', results: { 'a1:page:10': { status: 'ok', url: 'https://fb/1' } } });
  assert.equal((await syncSheetRows([row({ rev: 'v2', content: 'Khác' })], now)).rows[0].result, 'Đã đăng https://fb/1');
  assert.equal(posts()[0].content, 'Chào');
});

sheetTest('bài lỗi và đăng một phần báo lỗi đầu tiên', async () => {
  await syncSheetRows([row({ targets: ['Trang · Tour Việt', 'Nhóm · Phượt'] })], now);
  Object.assign(posts()[0], { status: 'partial', results: { 'a1:page:10': { status: 'ok' }, 'a1:group:20': { status: 'failed', error: 'bị chặn' } } });
  assert.equal((await syncSheetRows([row()], now)).rows[0].result, 'Đăng một phần 1/2: bị chặn');
  Object.assign(posts()[0], { status: 'failed', results: { 'a1:page:10': { status: 'failed', error: 'hết phiên' } } });
  assert.equal((await syncSheetRows([row()], now)).rows[0].result, 'Lỗi: hết phiên. Muốn đăng lại thì thêm dòng mới.');
});

sheetTest('một dòng lỗi không chặn dòng khác', async () => {
  const { rows } = await syncSheetRows([row({ targets: ['Trang · Lạ'] }), row({ id: 'r2' })], now);
  assert.equal(rows[0].result, 'Lỗi: Không thấy nơi đăng "Trang · Lạ". Chép đúng tên ở tab Nơi đăng.');
  assert.equal(rows[1].result, 'Đã hẹn 28/12 19:00');
});

sheetTest('đầu vào hỏng bị từ chối theo từng dòng', async () => {
  const { rows } = await syncSheetRows([row(), row({ content: 'bản hai' }), null, row({ id: 'r3', status: 'x' }), row({ id: 'r4', content: 'a'.repeat(60001) })], now);
  assert.equal(posts().length, 1);
  assert.match(rows[1].result, /^Lỗi: Trùng ID/);
  assert.match(rows[2].result, /^Lỗi: /);
  assert.match(rows[3].result, /^Lỗi: /);
  assert.match(rows[4].result, /^Lỗi: Nội dung dài quá/);
  await assert.rejects(syncSheetRows({} as any, now), /danh sách dòng/);
});

sheetTest('quá giờ 2 tiếng vẫn hẹn, quá 2 ngày thì lỗi', async () => {
  assert.match((await syncSheetRows([row({ at: '24/12/2026 05:00' })], now)).rows[0].result, /^Đã hẹn/);
  assert.match((await syncSheetRows([row({ id: 'r2', at: '22/12/2026 05:00' })], now)).rows[0].result, /^Lỗi: Giờ đăng đã qua hơn 1 ngày/);
});

sheetTest('đăng dở rồi bị hoãn: huy vẫn dừng được các nơi còn lại, giữ kết quả đã đăng', async () => {
  await syncSheetRows([row({ targets: ['Trang · Tour Việt', 'Nhóm · Phượt'] })], now);
  Object.assign(posts()[0], { retryOnly: true, note: 'Đã đăng 1/2 nơi', results: { 'a1:page:10': { status: 'ok' }, 'a1:group:20': { status: 'skipped', error: 'hạn mức' } } });
  assert.equal((await syncSheetRows([row({ status: 'cancelled' })], now)).rows[0].result, 'Đã huỷ');
  assert.equal(posts()[0].status, 'draft');
  assert.equal(posts()[0].results['a1:page:10'].status, 'ok');
  await syncSheetRows([row({ rev: 'v2', content: 'Khác' })], now);
  assert.equal(posts()[0].content, 'Chào', 'bài đã đăng một nơi thì không đổi nội dung');
});

const clip = { id: 'video_0123456789abcdefghij', rev: 't1', size: 10, type: 'video/mp4', name: 'a.mp4' };

sheetTest('bản mới còn phải tải tệp thì bản cũ không được đăng', async () => {
  await syncSheetRows([row()], now);
  const { rows } = await syncSheetRows([row({ rev: 'v2', content: 'Giá mới', files: [clip] })], now);
  assert.equal(rows[0].result, 'Đang tải 0%');
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('bản mới chỉ mới gửi gọn hoặc bị lỗi thì bản cũ cũng dừng', async () => {
  await syncSheetRows([row()], now);
  await syncSheetRows([{ id: 'r1', status: 'approved', rev: 'v2' }], now);
  assert.equal(posts()[0].status, 'draft');
  await syncSheetRows([row()], now);
  assert.equal(posts()[0].status, 'scheduled');
  const { rows } = await syncSheetRows([row({ rev: 'v3', targets: ['Trang · Không có'] })], now);
  assert.match(rows[0].result, /^Lỗi: Không thấy nơi đăng/);
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('đăng dở rồi duyệt bản mới: phần còn lại dừng, không đăng nội dung cũ', async () => {
  await syncSheetRows([row()], now);
  Object.assign(posts()[0], { results: { x: { status: 'ok' } }, note: 'Đã đăng 1/2 nơi, tạm hoãn', retryAfter: '2026-12-28T12:00:00Z' });
  const { rows } = await syncSheetRows([row({ rev: 'v2', content: 'Mới' })], now);
  assert.equal(posts()[0].status, 'draft');
  assert.equal(posts()[0].content, 'Chào');
  assert.equal(posts()[0].note, undefined);
  assert.equal(posts()[0].retryAfter, undefined);
  assert.match(rows[0].result, /^Đã dừng/);
});

sheetTest('nơi đăng chưa rõ đã lên chưa thì duyệt lại cũng không xoá dấu đó', async () => {
  await syncSheetRows([row()], now);
  posts()[0].results = { x: { status: 'failed', unsure: true, error: 'App tắt giữa lúc đăng' } };
  await syncSheetRows([row({ rev: 'v2', content: 'Mới' })], now);
  assert.equal(posts()[0].results?.x.unsure, true);
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('huỷ được cả khi một kênh đã bị gỡ khỏi app', async () => {
  await syncSheetRows([row()], now);
  store.getDb().accounts.length = 0;
  const { rows } = await syncSheetRows([row({ status: 'cancelled' })], now);
  assert.equal(rows[0].result, 'Đã huỷ');
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('lỗi chưa rõ đã lên chưa thì không xúi thêm dòng mới', async () => {
  await syncSheetRows([row()], now);
  Object.assign(posts()[0], { status: 'failed', results: { x: { status: 'failed', unsure: true, error: 'Bài có thể đã lên: kiểm tra trên Facebook rồi bấm đăng lại.' } } });
  const { rows } = await syncSheetRows([row()], now);
  assert.match(rows[0].result, /^Lỗi: Bài có thể đã lên/);
  assert.doesNotMatch(rows[0].result, /thêm dòng mới|\.\./);
});

sheetTest('hai nick trùng tên cùng một nhóm: mỗi lựa chọn trỏ đúng một nick', async () => {
  const twin = account('a2', 'Nick 1', '10');
  twin.groupsCache.groups = [{ id: '20', name: 'Phượt' }];
  store.getDb().accounts.push(twin);
  const groups = sheetTargets().filter((t) => t.target.type === 'group');
  assert.equal(new Set(groups.map((t) => t.label)).size, 2);
  await syncSheetRows([row({ targets: [groups[1].label] })], now);
  assert.equal(posts()[0].targets[0].accountId, 'a2');
});

sheetTest('tắt viết lại bằng AI thì bỏ bản AI đã lưu', async () => {
  await syncSheetRows([row()], now);
  Object.assign(posts()[0], { aiRewrite: true, rewrites: { k: { text: 'AI', status: 'ok' } } });
  updatePost(posts()[0].id, { aiRewrite: false });
  assert.equal(posts()[0].rewrites, undefined);
});

sheetTest('dòng bị xoá khi bài đang đăng thì app bảo Sheet giữ ID; bài đã xoá trong app thì thôi', async () => {
  const gone = { id: 'r1', status: 'cancelled', rev: 'deleted' };
  await syncSheetRows([row()], now);
  posts()[0].status = 'publishing';
  assert.equal((await syncSheetRows([gone], now)).rows[0].keep, true);
  posts()[0].status = 'scheduled';
  const stopped = (await syncSheetRows([gone], now)).rows[0];
  assert.deepEqual([stopped.result, stopped.keep, posts()[0].status], ['Đã huỷ', undefined, 'draft']);
  deletePost(posts()[0].id);
  assert.equal((await syncSheetRows([gone], now)).rows[0].result, 'Đã huỷ');
});

sheetTest('lịch hẹn trước bản sửa mà trỏ vào nick trùng tên thì dừng để chọn lại', async () => {
  await syncSheetRows([row()], now);
  delete (store.getDb() as any).postSheet.r1.exact;
  store.getDb().accounts.push(account('a2', 'Nick 1', '10'));
  const [reply] = (await syncSheetRows([row()], now)).rows;
  assert.match(reply.result, /Không thấy nơi đăng/);
  assert.equal(posts()[0].status, 'draft');
});

sheetTest('huỷ trên Sheet lúc bài đang đăng: không đăng nơi kế tiếp, không tự hẹn lại', async () => {
  const { io, publishPost } = await import('../dist/backend/modules/social/social/publisher.js');
  await syncSheetRows([row({ targets: ['Trang · Tour Việt', 'Nhóm · Phượt'] })], now);
  const real = { ...io };
  const cancel = () => syncSheetRows([row({ status: 'cancelled' })], now);
  let calls = 0;
  io.jitter = (async () => {}) as never;
  io.createPost = (async () => {
    calls++;
    const [reply] = (await cancel()).rows;
    assert.deepEqual([reply.result, reply.keep], ['Đang đăng', true]);
    return { url: 'https://fb/1' };
  }) as never;
  try { await publishPost(posts()[0].id); } finally { Object.assign(io, real); }
  assert.equal(calls, 1);
  assert.equal(posts()[0].status, 'draft');
  assert.equal((await cancel()).rows[0].keep, undefined);
});
