// Việc chạy trong trình duyệt của app. Mọi hàm chạm trình duyệt đều bị thay bằng hàm giả: không mở Facebook thật.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-desktop-test-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const bridge = await import('../dist/backend/modules/social/platforms/bridge.js');
const guard = await import('../dist/backend/modules/social/accounts/guard.js');
const tasks = await import('../dist/backend/modules/social/social/browser-tasks.js');
const outreach = await import('../dist/backend/modules/social/social/outreach.js');
const { setLogSink } = await import('../dist/backend/infrastructure/logger.js');
const { verifyRecipient } = await import('../dist/backend/modules/social/social/messenger.js');
const { buildOp } = await import('../dist/backend/modules/social/social/recorder.js');
const { allPhones, intentScore } = await import('../dist/shared/lead-text.js');

tasks.io.gap = async () => {};
// Ghi nốt trước khi đóng DB tạm, nếu không store thử ghi lại mãi và tiến trình test không thoát.
const dbTest = (fn: () => Promise<void>) => withTestDb(async () => { await fn(); await store.flushDb(); });

async function setup() {
  await store.initializeStore();
  const d = store.getDb();
  d.settings.automationPaused = false;
  d.bridge = { tasks: [] };
  d.capUsage = null;
  d.autoScan = null;
  d.leads = [];
  d.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Nick thử', cookies: {}, extra: { profileId: 'p1' } }];
  fs.mkdirSync(path.join(process.env.REVID_DATA_DIR!, 'profiles', 'p1'), { recursive: true });
  return d;
}

const dmItem = () => ({ id: 'dm_1', status: 'sending', text: 'chào', author: 'An', accountId: 'fb1', profileUrl: 'https://facebook.com/profile.php?id=100' });
function queueDm(d: ReturnType<typeof store.getDb>) {
  const task = bridge.enqueueDmTask({ accountId: 'fb1', ref: 'dm_1', userId: '100', text: 'chào', author: 'An' });
  d.outreach = { items: [{ ...dmItem(), taskId: task.id }] };
  return task;
}

test('SĐT và ý định: số viết cách quãng, +84, trùng một lần; mua > bán', () => {
  assert.deepEqual(allPhones('gọi 0987 654 321 hoặc +84901234567, lặp 0987654321').sort(), ['0901234567', '0987654321']);
  assert.equal(intentScore('cần mua gấp, báo giá giúp').kind, 'buyer');
  assert.equal(intentScore('chuyên bán sỉ, đại lý').kind, 'seller');
});

test('chỉ gõ tin khi đúng hội thoại và đúng tên', () => {
  assert.ok(verifyRecipient('/messages/t/100', 'Nguyễn Văn An', '100', 'nguyen van an').ok);
  assert.ok(verifyRecipient('/messages/e2ee/t/100/', '', '100', 'An').ok);
  assert.ok(!verifyRecipient('/messages/t/1000', '', '100').ok, 'id chỉ khớp một phần');
  assert.ok(!verifyRecipient('/messages/', '', '100').ok);
  assert.ok(!verifyRecipient('/messages/t/100', 'Trần Bình', '100', 'An Lê').ok);
  assert.ok(!verifyRecipient('/messages/t/100', '', '').ok);
});

test('ghi request: tạo op có tham số, bỏ cookie', () => {
  const op = buildOp({ method: 'POST', url: 'https://www.facebook.com/api/graphql/?q=1', requestHeaders: { Cookie: 'x', 'X-Fb-Lsd': 'abc' }, requestBody: 'doc_id=5&variables=%7B%7D', status: 200, at: 'lúc nào đó' }, 'facebook');
  assert.equal(op.label, 'Ghi POST GraphQL');
  assert.equal(op.url, 'https://www.facebook.com/api/graphql/?q=%7B%7Bq%7Curl%7D%7D');
  assert.equal(op.bodyTemplate, 'doc_id=%7B%7Bdoc_id%7Curl%7D%7D&variables=%7B%7Bvariables%7Curl%7D%7D');
  assert.equal(op.headers.cookie, undefined);
  assert.equal(op.headers['x-fb-lsd'], 'abc');
  const json = buildOp({ method: 'POST', url: 'https://www.tiktok.com/api/x', requestHeaders: {}, requestBody: '{"text":"a","n":2,"o":{"k":1}}', status: 200, at: '' }, 'tiktok');
  assert.equal(json.bodyTemplate, '{"text":"{{text}}","n":{{n}},"o":{{o|json}}}');
});

test('chỉ gọi tới đúng miền của nền tảng', dbTest(async () => {
  await setup();
  assert.ok(tasks.onPlatform('https://www.facebook.com/x', 'facebook'));
  assert.ok(!tasks.onPlatform('https://facebook.com.evil.example/x', 'facebook'));
  assert.ok(!tasks.onPlatform('http://www.facebook.com/x', 'facebook'));
}));

test('quét bài: lọc từ khoá và SĐT, lưu khách kèm tài khoản, tính hạn mức ngày', dbTest(async () => {
  const d = await setup();
  tasks.io.readGroupFeed = async () => [
    { url: 'https://facebook.com/groups/g/posts/1', text: 'cần mua máy, 0987654321', author: 'An' },
    { url: 'https://facebook.com/groups/g/posts/2', text: 'cần mua máy', author: 'Bình' },
    { url: 'https://facebook.com/groups/g/posts/3', text: 'bán nhà 0901234567', author: 'Chi' },
  ] as never;
  const task = bridge.enqueueScanTask(tasks.cleanScanRequest({ action: 'feed', options: { groupId: 'https://facebook.com/groups/gg/', keywords: 'cần mua', requirePhone: true } }));
  const done = await tasks.executeBrowserTask(task.id);
  assert.equal(done!.result.ok, true, done!.result.error);
  assert.equal(done!.result.scanned, 3);
  assert.equal(done!.result.kept, 1);
  assert.equal(d.leads[0].accountId, 'fb1');
  assert.equal(d.leads[0].groupId, 'gg');
  assert.equal(guard.capUsage('fb1').readPosts, 3);

  guard.addDailyUse('fb1', 'readPosts', guard.DAILY_CAPS.readPosts);
  tasks.io.readGroupFeed = async () => assert.fail('hết hạn mức thì không được mở trình duyệt') as never;
  const next = bridge.enqueueScanTask(tasks.cleanScanRequest({ action: 'feed', options: { groupId: 'gg' } }));
  assert.match((await tasks.executeBrowserTask(next.id))!.result.error, /hạn mức/);
  assert.equal(d.accounts[0].blockedUntil, undefined, 'app tự chặn thì không tính là bị nền tảng khoá');
}));

test('Facebook chặn: cho tài khoản nghỉ, việc sau không mở trình duyệt', dbTest(async () => {
  const d = await setup();
  tasks.io.scrollJoinedGroups = async () => { throw new Error('tài khoản bị checkpoint'); };
  const first = bridge.enqueueScanTask({ action: 'groups', accountId: 'fb1', options: { max: 10 } });
  await tasks.executeBrowserTask(first.id);
  assert.ok(d.accounts[0].blockedUntil);
  tasks.io.scrollJoinedGroups = async () => assert.fail('đang nghỉ thì không được chạy') as never;
  const second = bridge.enqueueScanTask({ action: 'groups', accountId: 'fb1', options: { max: 10 } });
  assert.match((await tasks.executeBrowserTask(second.id))!.result.error, /tạm nghỉ/);
}));

test('gửi tin: chạy đúng một lần rồi đánh dấu đã gửi', dbTest(async () => {
  const d = await setup();
  let sends = 0;
  tasks.io.sendDm = async () => { sends++; return { ok: true, sent: true }; };
  const task = queueDm(d);
  await tasks.executeBrowserTask(task.id);
  await tasks.executeBrowserTask(task.id);
  assert.equal(sends, 1);
  assert.equal(d.outreach.items[0].status, 'sent');
}));

test('dừng khẩn cấp: không gửi, tin trở về "đã duyệt"; tài khoản chỉ có cookie cũng không gửi', dbTest(async () => {
  const d = await setup();
  tasks.io.sendDm = async () => assert.fail('không được gửi') as never;
  const task = queueDm(d);
  d.settings.automationPaused = true;
  await tasks.executeBrowserTask(task.id);
  assert.equal(d.outreach.items[0].status, 'approved');
  d.outreach.items = [{ ...dmItem(), status: 'approved' }];
  await assert.rejects(outreach.queueSend('dm_1'), /dừng khẩn cấp/);

  d.settings.automationPaused = false;
  d.accounts[0].extra = {};
  const second = queueDm(d);
  assert.match((await tasks.executeBrowserTask(second.id))!.result.error, /chưa đăng nhập trong app/);
  assert.equal(d.outreach.items[0].status, 'approved');
}));

test('app tắt giữa lúc gửi: không tự gửi lại', dbTest(async () => {
  const d = await setup();
  const task = queueDm(d);
  bridge.startTask(task.id);
  tasks.failStaleTasks();
  assert.equal(d.outreach.items[0].status, 'failed');
  assert.equal(bridge.getTask(task.id)!.status, 'done');
}));

test('quét tự động: tối thiểu 15 phút, tới hạn mới xếp việc', dbTest(async () => {
  await setup();
  tasks.io.readGroupFeed = () => new Promise(() => {});
  const conf = tasks.saveAutoScan({ enabled: true, groups: 'https://facebook.com/groups/gg/', everyMinutes: 1 });
  assert.equal(conf.everyMinutes, 15);
  assert.equal(conf.accountId, 'fb1');
  assert.equal(tasks.runAutoScan(Date.now()), 1);
  assert.equal(tasks.runAutoScan(Date.now()), 0, 'chưa tới hạn');
  assert.throws(() => tasks.saveAutoScan({ enabled: true, groups: '' }), /ít nhất một nhóm/);
}));

test('tin đang gửi không sửa được; lịch sử ghi đúng nội dung đã đưa vào hàng gửi', withTestDb(async () => {
  await store.initializeStore();
  try {
    const d = store.getDb();
    d.outreach = { items: [{ ...dmItem(), status: 'sending', text: 'chào' }] };
    assert.throws(() => outreach.updateItem('dm_1', { text: 'khác' }), /đang được gửi/);
    assert.equal(d.outreach.items[0].text, 'chào');
    d.outreach.items[0].text = 'khác';   // lọt qua đường khác (vd. lượt gửi cũ sau khi tin bị trả về hàng chờ)
    outreach.applyDmResult('dm_1', { ok: true, sent: true }, 'chào');
    assert.equal(d.outreach.items[0].text, 'chào');
  } finally {
    await store.flushDb();
  }
}));

test('quét bài và bình luận giữ link hồ sơ của khách', dbTest(async () => {
  const d = await setup();
  tasks.io.readGroupFeed = async () => [{ url: 'https://facebook.com/groups/g/posts/9', text: 'cần mua 0987654321', author: 'An', authorUrl: 'https://www.facebook.com/groups/g/user/111/' }];
  await tasks.executeBrowserTask(bridge.enqueueScanTask(tasks.cleanScanRequest({ action: 'feed', options: { groupId: 'gg' } })).id);
  tasks.io.readPostComments = async () => [{ author: 'Bình', text: '0912345678', authorUrl: 'https://www.facebook.com/binh.tran?comment_id=1' }] as never;
  await tasks.executeBrowserTask(bridge.enqueueScanTask(tasks.cleanScanRequest({ action: 'comments', options: { url: 'https://facebook.com/groups/g/posts/9' } })).id);
  assert.deepEqual(d.leads.map((l: any) => l.authorUrl).sort(), ['https://www.facebook.com/binh.tran', 'https://www.facebook.com/profile.php?id=111']);
}));

test('hạn mức tin nhắn người dùng đặt được giữ ngay lúc gửi', dbTest(async () => {
  const d = await setup();
  d.guardActions = [];
  let sends = 0;
  tasks.io.sendDm = async () => { sends++; return { ok: true, sent: true }; };
  const first = queueDm(d);
  const second = bridge.enqueueDmTask({ accountId: 'fb1', ref: 'dm_2', userId: '101', text: 'chào', author: 'Bình' });
  d.outreach.settings = { daily: 1, hourly: 1 };
  d.outreach.items.push({ ...dmItem(), id: 'dm_2', taskId: second.id });
  await tasks.executeBrowserTask(first.id);
  await tasks.executeBrowserTask(second.id);
  assert.equal(sends, 1);
}));

test('khởi động lại giữa lúc gửi: qua cả hai bước khôi phục, tin vẫn là "lỗi, kiểm tra trước khi gửi lại"', dbTest(async () => {
  const d = await setup();
  bridge.startTask(queueDm(d).id);
  outreach.releaseStale({ olderThanMs: 0 });   // boot() → recover()
  tasks.failStaleTasks();                      // rồi mới tới startBrowserTasks()
  assert.equal(d.outreach.items[0].status, 'failed');
  assert.match(d.outreach.items[0].error, /kiểm tra Messenger/);
}));

test('chưa rõ tin đã đi chưa: không soạn nháp mới, không duyệt lại theo lô hay tự động', dbTest(async () => {
  const d = await setup();
  d.guardActions = [];
  tasks.io.sendDm = async () => ({ ok: false, sent: false, maybeSent: true, error: 'đã gõ nhưng chưa thấy ô soạn tin trống' }) as never;
  const task = queueDm(d);
  d.outreach.items[0].leadId = 'l1';
  d.leads = [{ id: 'l1', author: 'An', phones: [] }] as never;
  await tasks.executeBrowserTask(task.id);
  assert.equal(d.outreach.items[0].maybeSent, true);
  assert.equal((await outreach.draftBatch({ useAi: false })).created, 0);
  outreach.approve(['dm_1']);                                   // đường tự động (trợ lý)
  assert.equal(d.outreach.items[0].status, 'failed');
  outreach.approve(['dm_1', 'x'], { confirmed: true });         // duyệt theo lô
  assert.equal(d.outreach.items[0].status, 'failed');
  outreach.approve(['dm_1'], { confirmed: true });              // người dùng bấm riêng
  assert.equal(d.outreach.items[0].status, 'approved');
}));

test('nhật ký gửi tin không chứa tên hay id khách', dbTest(async () => {
  const d = await setup();
  const lines: string[] = [];
  setLogSink((e) => lines.push(JSON.stringify(e)));
  try {
    tasks.io.sendDm = async () => ({ ok: false, sent: false, error: 'không gửi vì hội thoại đang mở là "Khách Giả Z"' });
    const task = bridge.enqueueDmTask({ accountId: 'fb1', ref: 'dm_1', userId: '990011', text: 'chào', author: 'Khách Giả Z' });
    d.outreach = { items: [{ ...dmItem(), author: 'Khách Giả Z', taskId: task.id }] };
    await tasks.executeBrowserTask(task.id);
    tasks.io.sendDm = async () => { throw new Error('không gửi vì hội thoại đang mở là "Khách Giả Z" /messages/t/990011'); };
    const second = bridge.enqueueDmTask({ accountId: 'fb1', ref: 'dm_1', userId: '990011', text: 'chào', author: 'Khách Giả Z' });
    d.outreach.items[0] = { ...dmItem(), taskId: second.id };
    await tasks.executeBrowserTask(second.id);
    assert.ok(lines.length);
    assert.deepEqual(lines.filter((l) => /Khách Giả Z|990011/.test(l)), []);
  } finally { setLogSink(null); }
}));

test('cùng người ở bài khác: tin chưa rõ vẫn chặn soạn thêm', dbTest(async () => {
  const d = await setup();
  const profileUrl = 'https://www.facebook.com/profile.php?id=100';
  d.outreach = { items: [{ ...dmItem(), status: 'failed', maybeSent: true, leadId: 'l1', profileUrl }] };
  d.leads = [{ id: 'l2', author: 'An', authorUrl: profileUrl, phones: [] }] as never;
  assert.equal((await outreach.draftBatch({ useAi: false })).created, 0);
}));
