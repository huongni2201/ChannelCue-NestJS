import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { schedulePosts } = await import('../dist/backend/modules/chat-hub/domain/post-scheduler.mjs');

// Dựng scheduler với erp giả trong bộ nhớ và kênh giả; chỉ có `tick` chạy, không hẹn giờ.
function setup(post: Record<string, unknown>, channels: Record<string, any>, isPaused?: () => boolean) {
  const makeDocument = { id: 'd1', folder: 'Lịch đăng bài', name: 'bài', updatedAt: 1, content: JSON.stringify(post) };
  const store = { docs: [makeDocument], writes: 0 };
  const erp = {
    duePosts: async () => store.docs,
    updatePost: async (id: string, merge: (body: object) => object) => {
      const current = store.docs.find(d => d.id === id);
      if (!current || current.folder !== 'Lịch đăng bài') return false;
      current.content = JSON.stringify(merge(JSON.parse(current.content)));
      store.writes++;
      return true;
    },
    readOne: async (_db: string, _store: string, id: string) => store.docs.find((d) => d.id === id) ?? null,
  };
  const scheduler = schedulePosts({ erp, getConfig: () => ({ facebook: { pages: [] }, publishing: {} }), patchConfig: () => {}, reportError: () => {}, postChannels: { find: (code: string) => channels[code], list: () => [] }, startTimers: false, isPaused } as never);
  const state = () => JSON.parse(store.docs[0].content);
  const edit = (patch: Record<string, unknown>) => { store.docs = [{ ...store.docs[0], content: JSON.stringify({ ...state(), ...patch }) }]; };
  return { tick: scheduler.tick, state, edit, store };
}
const due = (extra: object = {}) => ({ status: 'approved', timestamp: Date.now() - 1000, content: 'hi', channel: ['bf:c1'], ...extra });

test('scheduler: bài Buffer chờ → tt "cho", nhịp sau status có link → "da-dang"', async () => {
  let status: any = { id: 'p1', link: 'https://tiktok.com/@a/video/1' };
  const channel = { name: 'tt', publish: async () => ({ id: 'p1', pending: true }), status: async () => status };
  const { tick, state } = setup(due(), { 'bf:c1': channel });
  await tick();
  assert.equal(state().results['bf:c1'].id, 'p1');
  assert.equal(state().results['bf:c1'].pending, true);
  assert.equal(state().status, 'pending');
  await tick();
  assert.deepEqual(state().results['bf:c1'], { id: 'p1', link: 'https://tiktok.com/@a/video/1' });
  assert.equal(state().status, 'published');
});

test('scheduler: gửi media cho publish (media riêng của kênh nếu có), kênh đã có id không đăng lại', async () => {
  const seen: any[] = [];
  const channel = { name: 'tt', publish: async (b: any) => { seen.push(b); return { id: 'x' }; } };
  const done = { name: 'fb', publish: async () => { throw new Error('không được đăng lại'); } };
  const { tick, state } = setup(due({ media: ['https://media.x.vn/a.mp4'], channelMedia: { 'bf:c1': ['https://media.x.vn/b.mp4'] }, channel: ['bf:c1', 'fb:1'], results: { 'fb:1': { id: '9' } } }), { 'bf:c1': channel, 'fb:1': done });
  await tick();
  assert.deepEqual(seen[0].media, ['https://media.x.vn/b.mp4']);
  assert.equal(state().status, 'published');
});

test('scheduler: Buffer báo lỗi (có id) → tt "loi", ghi tên kênh, không đăng lại kênh lỗi khác mỗi nhịp', async () => {
  let published = 0;
  const bf = { name: 'tt', publish: async () => ({ id: 'p1', pending: true }), status: async () => ({ id: 'p1', error: 'bị từ chối' }) };
  const fb = { name: 'fb', publish: async () => { published++; return { error: 'hết hạn token' }; } };
  const { tick, state } = setup(due({ channel: ['bf:c1', 'fb:1'] }), { 'bf:c1': bf, 'fb:1': fb });
  await tick();   // bf chờ, fb lỗi
  await tick();   // chỉ hỏi lại bf
  assert.equal(state().status, 'error');
  assert.match(state().error, /tt: bị từ chối/);
  assert.equal(published, 1);
});

test('scheduler: kênh Buffer đã lỗi vẫn giữ id → đặt lại "duyet" không tạo bài Buffer thứ hai', async () => {
  let created = 0;
  const bf = { name: 'tt', publish: async () => { created++; return { id: 'p1', pending: true }; }, status: async () => ({ id: 'p1', error: 'bị từ chối' }) };
  const { tick, state, edit } = setup(due(), { 'bf:c1': bf });
  await tick(); await tick();
  assert.equal(state().results['bf:c1'].id, 'p1');
  edit({ status: 'approved' });
  await tick();
  assert.equal(created, 1);
});

test('scheduler: chờ Buffer quá 6 giờ thì dừng hỏi, ghi lỗi nhưng giữ id', async () => {
  const bf = { name: 'tt', publish: async () => { throw new Error('không đăng'); }, status: async () => ({ id: 'p1', pending: true }) };
  const { tick, state } = setup(due({ status: 'pending', results: { 'bf:c1': { id: 'p1', pending: true, desde: Date.now() - 7 * 3600e3 } } }), { 'bf:c1': bf });
  await tick();
  assert.equal(state().results['bf:c1'].id, 'p1');
  assert.match(state().results['bf:c1'].error, /Quá 6 giờ/);
  assert.equal(state().status, 'error');
});

test('scheduler: hỏi lại mà chưa có gì mới thì không ghi lại bài', async () => {
  const bf = { name: 'tt', publish: async () => ({ id: 'p1', pending: true }), status: async () => ({ id: 'p1', pending: true }) };
  const { tick, store } = setup(due(), { 'bf:c1': bf });
  await tick();
  const writes = store.writes;
  await tick(); await tick();
  assert.equal(store.writes, writes);
});

test('scheduler: bài bị huỷ trước khi tới lượt thì không đăng; huỷ giữa lúc đăng vẫn giữ "huy"', async () => {
  let published = 0;
  const { tick, state, edit } = setup(due(), {});
  let run: ReturnType<typeof setup>;
  const slow = { name: 'tt', publish: async () => { published++; run.edit({ status: 'cancelled' }); return { id: 'p1' }; } };
  run = setup(due(), { 'bf:c1': slow });
  await run.tick();
  assert.equal(published, 1);   // đã bắt đầu đăng thì không dừng được…
  assert.equal(run.state().status, 'cancelled');   // …nhưng không ghi đè lệnh huỷ
  assert.equal(run.state().results['bf:c1'].id, 'p1');
  edit({ status: 'cancelled' });
  await tick();
  assert.equal(state().results, undefined);
});

test('scheduler: app tắt giữa hai kênh → kênh đã lên vẫn có id, tt giữ "duyet", nhịp sau chỉ đăng kênh còn lại', async () => {
  const posted: string[] = [];
  let crash = true;
  const a = { name: 'a', publish: async () => { posted.push('a'); return { id: 'pa' }; } };
  const b = { name: 'b', publish: async () => { if (crash) throw new Error('app tắt'); posted.push('b'); return { id: 'pb' }; } };
  const { tick, state } = setup(due({ channel: ['fb:a', 'fb:b'] }), { 'fb:a': a, 'fb:b': b });
  await tick();
  assert.equal(state().results['fb:a'].id, 'pa');
  assert.equal(state().status, 'approved');
  crash = false;
  await tick();
  assert.deepEqual(posted, ['a', 'b']);
  assert.equal(state().status, 'published');
});

test('scheduler: xóa giữa lúc đăng không tạo lại bài và không đăng tiếp kênh khác', async () => {
  let calls = 0, writesAtDelete = -1;
  const channel = { publish: async () => { calls++; writesAtDelete = store.writes; store.docs = []; return { id: 'sent' }; } };
  const { tick, store } = setup(due({ channel: ['a', 'b'] }), { a: channel, b: channel });
  await tick();
  assert.equal(store.writes, writesAtDelete);   // sau khi xoá không ghi thêm
  assert.equal(store.docs.length, 0);
  assert.equal(calls, 1);
});

test('scheduler: đang dừng khẩn cấp thì không đăng, bật lại mới đăng', async () => {
  let published = 0, paused = true;
  const channel = { name: 'tt', publish: async () => { published++; return { id: 'x' }; } };
  const { tick, state } = setup(due(), { 'bf:c1': channel }, () => paused);
  await tick();
  assert.equal(published, 0);
  assert.equal(state().status, 'approved');
  paused = false;
  await tick();
  assert.equal(published, 1);
});

test('scheduler: ghi dấu "đang đăng" trước khi đăng; app tắt giữa chừng thì báo lỗi, không đăng lại', async () => {
  let during: any, published = 0;
  let run: ReturnType<typeof setup>;
  const channel = { name: 'tt', publish: async () => { published++; during = run.state().results?.['bf:c1']; return { id: 'x' }; } };
  run = setup(due(), { 'bf:c1': channel });
  await run.tick();
  assert.equal(during?.publishing, true);
  assert.equal(run.state().results['bf:c1'].publishing, undefined);

  run = setup(due({ results: { 'bf:c1': { publishing: true } } }), { 'bf:c1': channel });
  await run.tick();
  assert.equal(published, 1);
  assert.equal(run.state().status, 'error');
  assert.match(run.state().error, /kiểm tra/);
});

test('scheduler: kênh ném lỗi ở một bài không chặn các bài sau, lỗi được báo ra', async () => {
  const makeDocument = (id: string, channel: string) => ({ id, folder: 'Lịch đăng bài', name: id, updatedAt: 1, content: JSON.stringify(due({ channel: [channel] })) });
  const docs = [makeDocument('d1', 'failed'), makeDocument('d2', 'good')], errors: string[] = [];
  const erp = {
    duePosts: async () => docs,
    readOne: async (_db: string, _store: string, id: string) => docs.find((d) => d.id === id) ?? null,
    updatePost: async (id: string, merge: (body: object) => object) => { const d = docs.find((x) => x.id === id)!; d.content = JSON.stringify(merge(JSON.parse(d.content))); return true; },
  };
  const channels: Record<string, unknown> = { failed: { publish: async () => { throw new Error('kênh hỏng'); } }, good: { publish: async () => ({ id: 'x' }) } };
  const { tick } = schedulePosts({ erp, getConfig: () => ({ facebook: { pages: [] }, publishing: {} }), patchConfig: () => {}, reportError: (_c: string, e: string) => errors.push(e), postChannels: { find: (code: string) => channels[code], list: () => [] }, listChannels: () => [], browserPool: null, startTimers: false } as never);
  await tick();
  assert.equal(JSON.parse(docs[1].content).status, 'published');
  assert.equal(JSON.parse(docs[0].content).status, 'approved');
  assert.match(errors.join(), /kênh hỏng/);
});

for (const [label, patch, kept] of [
  ['chuyển về nháp', { status: 'draft' }, { status: 'draft' }],
  ['dời giờ', { timestamp: Date.now() + 3600e3 }, { status: 'approved' }],
  ['bỏ kênh B', { channel: ['fb:a'] }, { status: 'published', channel: ['fb:a'] }],
  ['huỷ', { status: 'cancelled' }, { status: 'cancelled' }],
] as const) {
  test(`scheduler: ${label} khi đang gửi kênh A thì không gửi kênh B, giữ sửa của chủ`, async () => {
    const posted: string[] = [];
    let run: ReturnType<typeof setup>;
    const a = { name: 'a', publish: async () => { posted.push('a'); run.edit(patch); return { id: 'pa' }; } };
    const b = { name: 'b', publish: async () => { posted.push('b'); return { id: 'pb' }; } };
    run = setup(due({ channel: ['fb:a', 'fb:b'] }), { 'fb:a': a, 'fb:b': b });
    await run.tick();
    await run.tick();
    assert.deepEqual(posted, ['a']);
    assert.equal(run.state().results['fb:a'].id, 'pa');
    assert.equal(run.state().results['fb:b'], undefined);
    for (const [key, value] of Object.entries(kept)) assert.deepEqual(run.state()[key], value, key);
  });
}

test('scheduler: sửa nội dung và thêm kênh khi đang gửi → kênh sau nhận bản mới, kênh thêm được đăng ở nhịp sau', async () => {
  const posted: string[] = [];
  let run: ReturnType<typeof setup>;
  const channel = (key: string, then?: () => void) => ({ name: key, publish: async (body: { content: string }) => { posted.push(key + ':' + body.content); then?.(); return { id: 'p' + key }; } });
  run = setup(due({ channel: ['fb:a', 'fb:b'] }), { 'fb:a': channel('a', () => run.edit({ content: 'mới', channel: ['fb:a', 'fb:b', 'fb:c'] })), 'fb:b': channel('b'), 'fb:c': channel('c') });
  await run.tick();
  assert.deepEqual(posted, ['a:hi', 'b:mới']);
  assert.equal(run.state().status, 'approved');   // còn kênh chưa gửi
  await run.tick();
  assert.deepEqual(posted, ['a:hi', 'b:mới', 'c:mới']);
  assert.equal(run.state().status, 'published');
});

test('scheduler: bài đã đủ kết quả nhưng chưa chốt trạng thái → chốt trong một nhịp, không gọi publish', async () => {
  const never = { name: 'a', publish: async () => { throw new Error('không được đăng lại'); } };
  const { tick, state } = setup(due({ channel: ['fb:a', 'fb:b'], results: { 'fb:a': { id: '1' }, 'fb:b': { id: '2' } } }), { 'fb:a': never, 'fb:b': never });
  await tick();
  assert.equal(state().status, 'published');
});

test('scheduler: kênh "chưa rõ" không tự đăng lại, duyệt lại một chạm cũng không đăng', async () => {
  let calls = 0;
  const channel = { name: 'Page', publish: async () => { calls++; return { error: 'Chưa rõ đã đăng chưa', unknown: true }; } };
  const { tick, state, edit } = setup(due({ channel: ['fb:1'] }), { 'fb:1': channel });
  await tick();
  assert.equal(state().status, 'error');
  assert.match(state().error, /Page: Chưa rõ/);
  await tick();
  edit({ status: 'approved' });
  await tick();
  assert.equal(calls, 1);
  assert.equal(state().status, 'error');
  assert.equal(state().results['fb:1'].unknown, true);
});

test('scheduler: duyệt lại mà vẫn lỗi y như cũ thì dừng ở "loi", không kẹt dấu đang đăng', async () => {
  let calls = 0;
  const channel = { name: 'Page', publish: async () => { calls++; return { error: 'token hỏng' }; } };
  const { tick, state, edit } = setup(due({ channel: ['fb:1'] }), { 'fb:1': channel });
  await tick();
  edit({ status: 'approved' });
  await tick();
  await tick();
  assert.equal(calls, 2);
  assert.equal(state().status, 'error');
  assert.deepEqual(state().results['fb:1'], { error: 'token hỏng' });
});

test('scheduler: kênh chưa rõ kết quả rồi dừng khẩn cấp → duyệt lại không đăng kênh đó lần hai', async () => {
  let paused = false, aCalls = 0, bCalls = 0;
  const a = { name: 'a', publish: async () => { aCalls++; paused = true; return { unknown: true, error: 'hết giờ chờ' }; } };
  const b = { name: 'b', publish: async () => { bCalls++; return { id: 'b1' }; } };
  const { tick, state, edit } = setup(due({ channel: ['bf:a', 'bf:b'] }), { 'bf:a': a, 'bf:b': b }, () => paused);
  await tick();
  assert.equal(state().results['bf:a'].unknown, true);
  paused = false;
  await tick();
  edit({ status: 'approved' });
  await tick();
  assert.equal(aCalls, 1);
  assert.equal(bCalls, 1);
});

test('kênh trình duyệt: lỗi sau khi đã bấm Đăng là "chưa rõ", lỗi trước đó thì không', async () => {
  const { chromium } = await import('playwright-core');
  const { createBrowserPool } = await import('../dist/backend/modules/chat-hub/lib/browser.mjs');
  let canPost = true;
  const locator: any = new Proxy({}, { get: (_, key) => key === 'waitFor'
    ? async (o?: { state?: string }) => { if (o?.state === 'detached' || !canPost) throw new Error('hết giờ chờ'); }
    : key === 'evaluate' ? async () => false : key === 'click' ? async () => {} : () => locator });
  const page = { goto: async () => {}, getByRole: () => locator, keyboard: { insertText: async () => {} }, close: async () => {} };
  const real = chromium.launchPersistentContext;
  chromium.launchPersistentContext = (async () => ({ cookies: async () => [{ name: 'c_user', value: '1', domain: '.facebook.com' }], pages: () => [], newPage: async () => page, on: () => {}, close: async () => {} })) as never;
  const folder = mkdtempSync(join(tmpdir(), 'cc-pool-'));
  try {
    const pool = createBrowserPool({ folder, reportError: () => {} });
    const after: any = await pool.publish({ id: 'x', kind: 'fbcn' }, { content: 'hi' });
    assert.equal(after.unknown, true);
    canPost = false;   // nút Đăng không hiện: chắc chắn chưa đăng
    const before: any = await pool.publish({ id: 'x', kind: 'fbcn' }, { content: 'hi' });
    assert.equal(before.unknown, undefined);
    assert.ok(before.error);
  } finally {
    chromium.launchPersistentContext = real;
    rmSync(folder, { recursive: true, force: true });
  }
});

/** Chạy "AI tự lên lịch" nhiều lượt với AI và kho giả; trả giờ (HH:MM) và ngày của mọi bài đã xếp. */
async function plan(autoSchedule: Record<string, unknown>, rounds: number) {
  const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
  const { withTestDb } = await import('./helpers/db.mts');
  const docs: { folder: string; content: string }[] = [];
  const real = http.post;
  http.post = (async (_url: string, body: { messages: { content: string }[] }) => {
    const count = Number(/Viết (\d+) bài/.exec(body.messages[0].content)![1]);
    const posts = Array.from({ length: count }, (_, i) => ({ idea: `ý ${i}`, variants: { fb1: `bài ${i}` } }));
    return { status: 200, data: { choices: [{ message: { content: JSON.stringify({ posts }) } }] } };
  }) as never;
  try {
    await withTestDb(async () => {
      const erp = { planningDocuments: async () => docs, readAll: async () => [], writeMany: async (rows: any[]) => { docs.push(...rows.filter((r) => r.store === 'documents').map((r) => r.v)); } };
      const scheduler = schedulePosts({ erp, getConfig: () => ({ apiKey: 'k', apiBaseUrl: 'http://x.test', model: 'm', autoSchedule: { enabled: true, autoApprove: true, ...autoSchedule } }), patchConfig: () => {}, reportError: () => {}, startTimers: false, listChannels: () => [{ code: 'fb1', kind: 'facebook' }], postChannels: {} } as never);
      for (let i = 0; i < rounds; i++) await scheduler.dailyRepeat();
    })();
  } finally { http.post = real; }
  return docs.map((d) => new Date(JSON.parse(d.content).timestamp)).map((t) => ({ day: t.toDateString(), time: t.toTimeString().slice(0, 5) }));
}

test('AI tự lên lịch: giờ tối nhiều bài không tràn sang hôm sau, chạy lại không thêm bài thừa', async () => {
  const slots = await plan({ days: 2, perDay: 3, hours: '19:00' }, 3);
  assert.equal(slots.length, 6);
  assert.equal(new Set(slots.map((s) => s.day)).size, 2);
  assert.deepEqual(slots.slice(0, 3).map((s) => s.time), ['19:00', '20:40', '22:20']);
});

test('AI tự lên lịch: còn đủ chỗ trong ngày thì vẫn cách nhau 3 giờ; 00:30 không bị đổi thành 19:30', async () => {
  assert.deepEqual((await plan({ days: 1, perDay: 2, hours: '19:00' }, 1)).map((s) => s.time), ['19:00', '22:00']);
  assert.deepEqual((await plan({ days: 1, perDay: 1, hours: '00:30' }, 1)).map((s) => s.time), ['00:30']);
});

test('scheduler: kênh bị chặn (Page lĩnh vực khác) ghi lỗi, không gọi đăng, kênh còn lại vẫn đăng', async () => {
  const blocked = { name: 'B', blocked: 'Page này không thuộc lĩnh vực mặc định', publish: async () => { throw new Error('không được gọi'); } };
  const other = { name: 'tt', publish: async () => ({ id: 'x' }) };
  const { tick, state } = setup(due({ channel: ['fb:2', 'bf:c1'] }), { 'fb:2': blocked, 'bf:c1': other });
  await tick();
  assert.equal(state().results['fb:2'].error, blocked.blocked);
  assert.equal(state().results['bf:c1'].id, 'x');
  assert.equal(state().status, 'error');
});

test('scheduler: AI lên lịch bỏ kênh bị chặn', async () => {
  const scheduler = schedulePosts({ erp: { planningDocuments: async () => [] }, getConfig: () => ({ apiKey: 'gia' }), patchConfig: () => {}, reportError: () => {}, startTimers: false,
    listChannels: () => [{ code: 'fb:2', name: 'B', kind: 'facebook', blocked: 'chặn' }] } as never);
  await assert.rejects(scheduler.dailyRepeat(), /Chưa có kênh đăng nào/);
});
