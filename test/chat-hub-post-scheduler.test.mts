import assert from 'node:assert/strict';
import { test } from 'node:test';

const { schedulePosts } = await import('../dist/backend/modules/chat-hub/domain/post-scheduler.mjs');

// Dựng scheduler với erp giả trong bộ nhớ và kênh giả; chỉ có `tick` chạy, không hẹn giờ.
function setup(post: Record<string, unknown>, channels: Record<string, any>) {
  const doc = { id: 'd1', thuMuc: 'Lịch đăng bài', ten: 'bài', sua: 1, noiDung: JSON.stringify(post) };
  const store = { docs: [doc], writes: 0 };
  const erp = {
    duePosts: async () => store.docs,
    updatePost: async (id: string, merge: (body: object) => object) => {
      const current = store.docs.find(d => d.id === id);
      if (!current || current.thuMuc !== 'Lịch đăng bài') return false;
      current.noiDung = JSON.stringify(merge(JSON.parse(current.noiDung)));
      store.writes++;
      return true;
    },
    readOne: async (_db: string, _kho: string, id: string) => store.docs.find((d) => d.id === id) ?? null,
  };
  const scheduler = schedulePosts({ erp, getConfig: () => ({ facebook: { pages: [] }, dangBai: {} }), patchConfig: () => {}, reportError: () => {}, postChannels: { find: (ma: string) => channels[ma], list: () => [] }, startTimers: false } as never);
  const state = () => JSON.parse(store.docs[0].noiDung);
  const edit = (patch: Record<string, unknown>) => { store.docs = [{ ...store.docs[0], noiDung: JSON.stringify({ ...state(), ...patch }) }]; };
  return { tick: scheduler.tick, state, edit, store };
}
const due = (extra: object = {}) => ({ tt: 'duyet', luc: Date.now() - 1000, noiDung: 'hi', kenh: ['bf:c1'], ...extra });

test('scheduler: bài Buffer chờ → tt "cho", nhịp sau status có link → "da-dang"', async () => {
  let status: any = { id: 'p1', link: 'https://tiktok.com/@a/video/1' };
  const channel = { name: 'tt', publish: async () => ({ id: 'p1', cho: true }), status: async () => status };
  const { tick, state } = setup(due(), { 'bf:c1': channel });
  await tick();
  assert.equal(state().ketQua['bf:c1'].id, 'p1');
  assert.equal(state().ketQua['bf:c1'].cho, true);
  assert.equal(state().tt, 'cho');
  await tick();
  assert.deepEqual(state().ketQua['bf:c1'], { id: 'p1', link: 'https://tiktok.com/@a/video/1' });
  assert.equal(state().tt, 'da-dang');
});

test('scheduler: gửi media cho publish (media riêng của kênh nếu có), kênh đã có id không đăng lại', async () => {
  const seen: any[] = [];
  const channel = { name: 'tt', publish: async (b: any) => { seen.push(b); return { id: 'x' }; } };
  const done = { name: 'fb', publish: async () => { throw new Error('không được đăng lại'); } };
  const { tick, state } = setup(due({ media: ['https://media.x.vn/a.mp4'], mediaRieng: { 'bf:c1': ['https://media.x.vn/b.mp4'] }, kenh: ['bf:c1', 'fb:1'], ketQua: { 'fb:1': { id: '9' } } }), { 'bf:c1': channel, 'fb:1': done });
  await tick();
  assert.deepEqual(seen[0].media, ['https://media.x.vn/b.mp4']);
  assert.equal(state().tt, 'da-dang');
});

test('scheduler: Buffer báo lỗi (có id) → tt "loi", ghi tên kênh, không đăng lại kênh lỗi khác mỗi nhịp', async () => {
  let published = 0;
  const bf = { name: 'tt', publish: async () => ({ id: 'p1', cho: true }), status: async () => ({ id: 'p1', loi: 'bị từ chối' }) };
  const fb = { name: 'fb', publish: async () => { published++; return { loi: 'hết hạn token' }; } };
  const { tick, state } = setup(due({ kenh: ['bf:c1', 'fb:1'] }), { 'bf:c1': bf, 'fb:1': fb });
  await tick();   // bf chờ, fb lỗi
  await tick();   // chỉ hỏi lại bf
  assert.equal(state().tt, 'loi');
  assert.match(state().loi, /tt: bị từ chối/);
  assert.equal(published, 1);
});

test('scheduler: kênh Buffer đã lỗi vẫn giữ id → đặt lại "duyet" không tạo bài Buffer thứ hai', async () => {
  let created = 0;
  const bf = { name: 'tt', publish: async () => { created++; return { id: 'p1', cho: true }; }, status: async () => ({ id: 'p1', loi: 'bị từ chối' }) };
  const { tick, state, edit } = setup(due(), { 'bf:c1': bf });
  await tick(); await tick();
  assert.equal(state().ketQua['bf:c1'].id, 'p1');
  edit({ tt: 'duyet' });
  await tick();
  assert.equal(created, 1);
});

test('scheduler: chờ Buffer quá 6 giờ thì dừng hỏi, ghi lỗi nhưng giữ id', async () => {
  const bf = { name: 'tt', publish: async () => { throw new Error('không đăng'); }, status: async () => ({ id: 'p1', cho: true }) };
  const { tick, state } = setup(due({ tt: 'cho', ketQua: { 'bf:c1': { id: 'p1', cho: true, desde: Date.now() - 7 * 3600e3 } } }), { 'bf:c1': bf });
  await tick();
  assert.equal(state().ketQua['bf:c1'].id, 'p1');
  assert.match(state().ketQua['bf:c1'].loi, /Quá 6 giờ/);
  assert.equal(state().tt, 'loi');
});

test('scheduler: hỏi lại mà chưa có gì mới thì không ghi lại bài', async () => {
  const bf = { name: 'tt', publish: async () => ({ id: 'p1', cho: true }), status: async () => ({ id: 'p1', cho: true }) };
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
  const slow = { name: 'tt', publish: async () => { published++; run.edit({ tt: 'huy' }); return { id: 'p1' }; } };
  run = setup(due(), { 'bf:c1': slow });
  await run.tick();
  assert.equal(published, 1);   // đã bắt đầu đăng thì không dừng được…
  assert.equal(run.state().tt, 'huy');   // …nhưng không ghi đè lệnh huỷ
  assert.equal(run.state().ketQua['bf:c1'].id, 'p1');
  edit({ tt: 'huy' });
  await tick();
  assert.equal(state().ketQua, undefined);
});

test('scheduler: app tắt giữa hai kênh → kênh đã lên vẫn có id, tt giữ "duyet", nhịp sau chỉ đăng kênh còn lại', async () => {
  const posted: string[] = [];
  let crash = true;
  const a = { name: 'a', publish: async () => { posted.push('a'); return { id: 'pa' }; } };
  const b = { name: 'b', publish: async () => { if (crash) throw new Error('app tắt'); posted.push('b'); return { id: 'pb' }; } };
  const { tick, state } = setup(due({ kenh: ['fb:a', 'fb:b'] }), { 'fb:a': a, 'fb:b': b });
  await assert.rejects(tick());
  assert.equal(state().ketQua['fb:a'].id, 'pa');
  assert.equal(state().tt, 'duyet');
  crash = false;
  await tick();
  assert.deepEqual(posted, ['a', 'b']);
  assert.equal(state().tt, 'da-dang');
});

test('scheduler: xóa giữa lúc đăng không tạo lại bài và không đăng tiếp kênh khác', async () => {
  let calls = 0;
  const channel = { publish: async () => { calls++; store.docs = []; return { id: 'sent' }; } };
  const { tick, store } = setup(due({ kenh: ['a', 'b'] }), { a: channel, b: channel });
  await tick();
  assert.equal(store.writes, 0);
  assert.equal(calls, 1);
});
