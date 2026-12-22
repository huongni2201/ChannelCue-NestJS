import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-fixes-test-${process.pid}`);
const { query } = await import('../dist/backend/infrastructure/db.js');
const store = await import('../dist/backend/infrastructure/store.js');
const util = await import('../dist/backend/infrastructure/util.js');
const { denyForwardedRequest } = await import('../dist/backend/modules/social/app.js');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { Telegram } = await import('../dist/backend/modules/chat-hub/channels/telegram.mjs');
const { ZaloOA } = await import('../dist/backend/modules/chat-hub/channels/zalo-oa.mjs');
const { WebChat } = await import('../dist/backend/modules/chat-hub/channels/web-chat.mjs');
const { isInternalIp } = await import('../dist/backend/modules/chat-hub/lib/web-content.mjs');
const { publishPost, publishNow } = await import('../dist/backend/modules/social/social/publisher.js');
const bridge = await import('../dist/backend/modules/social/platforms/bridge.js');
const outreach = await import('../dist/backend/modules/social/social/outreach.js');
const { __runTool } = await import('../dist/backend/modules/social/ai/agent-tools.js');

function makeEngine(config: Record<string, any>) {
  const engine = new ReplyEngine({
    getConfig: () => config, patchConfig: (p: object) => Object.assign(config, p),
    knowledgeBase: {} as never, inbox: { recordMessage: async () => 'k' } as never, logEvent: () => {}, tickets: {} as never,
  });
  engine.erp = { readAll: async () => [{ id: 'nv1', ma: 'NV01', ten: 'An' }] } as never;
  return engine;
}

test('#toi: người lạ không tự nhận làm nhân viên; mã nối dùng một lần do chủ cấp', async () => {
  const config: Record<string, any> = { enabled: false, ownerCode: 'CHU-1', ownerChannel: { channel: 'telegram', contactId: '1' } };
  const engine = makeEngine(config);
  await engine.reply('web', 'stranger', '#toi NV01');
  assert.equal(config.staffChannels, undefined);
  const issued = String(await engine.reply('telegram', '1', '#ma NV01'));
  const code = /#toi NV01 (\w+)/.exec(issued)![1];
  await engine.reply('zalo', 'staff', `#toi NV01 ${code}`);
  assert.equal(config.staffChannels.nv1.contactId, 'staff');
  await engine.reply('zalo', 'thief', `#toi NV01 ${code}`);
  assert.equal(config.staffChannels.nv1.contactId, 'staff');
});

test('mã chủ shop không nối được từ khung chat web', async () => {
  const config: Record<string, any> = { enabled: false, ownerCode: 'CHU-1' };
  await makeEngine(config).reply('web', 'stranger', 'CHU-1');
  assert.equal(config.ownerChannel, undefined);
});

test('trợ lý bật chờ duyệt: trả lời, tin chăm khách và bình luận chỉ dừng ở nháp', withTestDb(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.settings.agent = { requireApproval: true };
  d.inbox = [{ id: 'ib_1', status: 'new', platform: 'facebook' }];
  d.outreach = { items: [{ id: 'dm_1', status: 'draft', text: 'chào', profileUrl: 'https://facebook.com/profile.php?id=1' }] };
  await __runTool('reply_message', { itemId: 'ib_1', text: 'dạ có' });
  await __runTool('send_outreach', { ids: ['dm_1'] });
  await __runTool('engage', { urls: ['https://facebook.com/a'], accountIds: ['x'], comments: ['hay'] });
  assert.equal(d.inbox[0].status, 'new');
  assert.equal(d.inbox[0].suggestion, 'dạ có');
  assert.equal(d.outreach.items[0].status, 'draft');
  assert.equal((d.engagements || []).length, 0);
}));

test('tin chăm khách: chưa duyệt không gửi, đã duyệt chỉ xếp hàng một lần', withTestDb(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.bridge = { tasks: [] };
  d.outreach = { items: [{ id: 'dm_1', status: 'draft', text: 'chào', profileUrl: 'https://facebook.com/profile.php?id=1' }] };
  await assert.rejects(outreach.queueSend('dm_1'), /duyệt/);
  outreach.approve(['dm_1']);
  await outreach.queueSend('dm_1');
  await assert.rejects(outreach.queueSend('dm_1'), /đang được gửi/);
  assert.equal(d.bridge.tasks.length, 1);
}));

test('app tắt giữa lúc đăng: nơi đang chạy không bị đăng lại cho tới khi người bấm đăng lại', withTestDb(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.posts = [{ id: 'p', status: 'scheduled', targets: [{ accountId: 'a', type: 'group', targetId: '1' }], results: { 'a:group:1': { status: 'running' } } }];
  await publishPost('p');
  assert.equal(d.posts[0].results['a:group:1'].unsure, true);
  assert.equal(d.posts[0].status, 'failed');
  await publishNow('p', { onlyFailed: true });
  assert.equal(d.posts[0].results['a:group:1'].unsure, undefined);
}));

test('extension hỏi việc chỉ ghi phần bridge, không ghi lại cả DB', withTestDb(async () => {
  await store.initializeStore();
  await store.saveDbNow();
  store.getDb().settings.marker = 'chua-luu';
  bridge.touch('facebook');
  await store.flushDb();
  const { rows } = await query("SELECT payload FROM cc_state WHERE section='settings'");
  assert.doesNotMatch(String(rows[0]?.payload), /chua-luu/);
}));

test('GET /api/bridge/next từ trang web lạ bị chặn, extension và dashboard vẫn lấy được', () => {
  const status = (headers: Record<string, string>) => {
    let code = 0;
    const res = { writeHead: (s: number) => { code = s; }, end: () => {} };
    denyForwardedRequest({ url: '/api/bridge/next', method: 'GET', headers: { host: '127.0.0.1:8788', ...headers } } as never, res as never);
    return code;
  };
  assert.equal(status({ 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(status({ 'sec-fetch-site': 'same-site' }), 403);
  assert.equal(status({ 'sec-fetch-site': 'none' }), 0);
  assert.equal(status({ 'sec-fetch-site': 'cross-site', origin: 'chrome-extension://fjideiomhmbciojnpmlhljbaembafhei' }), 0);
  assert.equal(status({}), 0);
});

test('khung chat web có trần số tin mỗi ngày, sang ngày mới tính lại', () => {
  const web = new WebChat({ replyEngine: {} as never, inbox: {} as never, reportError: () => {} });
  const day1 = Date.UTC(2030, 0, 1, 5);
  for (let i = 0; i < 500; i++) assert.equal(web.allowToday(day1), true);
  assert.equal(web.allowToday(day1), false);
  assert.equal(web.allowToday(day1 + 48 * 3600e3), true);
});

test('Telegram: một khách chờ AI không chặn khách khác', async () => {
  const realGet = http.get;
  const seen: number[] = [];
  let release = () => {};
  const gate = new Promise<void>((done) => { release = done; });
  const tg = new Telegram({
    replyEngine: { reply: async (_c: string, id: number) => { seen.push(id); if (id === 1) await gate; return null; } } as never,
    inbox: {} as never, getConfig: () => ({ telegram: { token: 't' } }), reportError: () => {},
  });
  let polls = 0;
  http.get = (async () => {
    if (polls++) { tg.running = false; return { data: { ok: true, result: [] } }; }
    return { data: { ok: true, result: [1, 2].map((id) => ({ update_id: id, message: { message_id: id, chat: { id, type: 'private' }, from: {}, text: 'hi' } })) } };
  }) as never;
  try {
    const loop = tg.start();
    await new Promise((done) => setTimeout(done, 50));
    assert.deepEqual(seen, [1, 2]);
    release();
    await loop;
  } finally { release(); tg.running = false; http.get = realGet; }
});

test('Zalo OA: hai lượt làm mới token cùng lúc chỉ gọi Zalo một lần', async () => {
  const realPost = http.post;
  let calls = 0;
  http.post = (async () => { calls++; return { status: 200, data: { access_token: 'a', refresh_token: 'b' } }; }) as never;
  try {
    const oa = new ZaloOA({ replyEngine: {} as never, inbox: {} as never, reportError: () => {}, patchConfig: () => {},
      getConfig: () => ({ zaloOA: { appId: '1', secretKey: 's', refreshToken: 'r' } }) });
    await Promise.all([oa.refreshToken(), oa.refreshToken()]);
    assert.equal(calls, 1);
  } finally { http.post = realPost; }
});

test('CSV: ô bắt đầu như công thức bị vô hiệu, số âm giữ nguyên', () => {
  assert.equal(util.noFormula('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
  assert.equal(util.noFormula('@cmd'), "'@cmd");
  assert.equal(util.noFormula('+1+1'), "'+1+1");
  assert.equal(util.noFormula('-5000'), '-5000');
  assert.equal(util.noFormula('An'), 'An');
});

test('chat chặn cùng các dải IP nội bộ như Video Studio', () => {
  for (const ip of ['192.0.0.1', '198.18.0.1', '224.0.0.1', '::ffff:100.64.0.1']) assert.equal(isInternalIp(ip), true, ip);
  assert.equal(isInternalIp('8.8.8.8'), false);
});
