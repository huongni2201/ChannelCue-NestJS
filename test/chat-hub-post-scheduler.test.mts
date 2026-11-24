import assert from 'node:assert/strict';
import { test } from 'node:test';

const { schedulePosts } = await import('../apps/chat-hub/dist/domain/post-scheduler.mjs');

// Dựng scheduler với erp giả trong bộ nhớ và kênh giả; chỉ có `tick` chạy, không hẹn giờ.
function setup(post: Record<string, unknown>, channels: Record<string, any>) {
  const doc = { id: 'd1', thuMuc: 'Lịch đăng bài', ten: 'bài', sua: 1, noiDung: JSON.stringify(post) };
  const store = { docs: [doc] };
  const erp = {
    readAll: async () => store.docs,
    writeMany: async (changes: any[]) => { for (const c of changes) store.docs = store.docs.map((d) => (d.id === c.id ? c.v : d)); },
  };
  schedulePosts({ erp, getConfig: () => ({ facebook: { pages: [] }, dangBai: {} }), patchConfig: () => {}, reportError: () => {}, postChannels: { find: (ma: string) => channels[ma], list: () => [] }, startTimers: false } as never);
  const state = () => JSON.parse(store.docs[0].noiDung);
  return { tick: (schedulePosts as any).tick as () => Promise<void>, state };
}

test('scheduler: bài Buffer chờ → tt "cho", nhịp sau status có link → "da-dang"', async () => {
  let status: any = { id: 'p1', link: 'https://tiktok.com/@a/video/1' };
  const channel = { name: 'tt', publish: async () => ({ id: 'p1', cho: true }), status: async () => status };
  const { tick, state } = setup({ tt: 'duyet', luc: Date.now() - 1000, noiDung: 'hi', kenh: ['bf:c1'] }, { 'bf:c1': channel });
  await tick();
  assert.deepEqual(state().ketQua['bf:c1'], { id: 'p1', cho: true });
  assert.equal(state().tt, 'cho');
  await tick();
  assert.deepEqual(state().ketQua['bf:c1'], { id: 'p1', link: 'https://tiktok.com/@a/video/1' });
  assert.equal(state().tt, 'da-dang');
});

test('scheduler: gửi media cho publish, kênh đã có id không đăng lại', async () => {
  const seen: any[] = [];
  const channel = { name: 'tt', publish: async (b: any) => { seen.push(b); return { id: 'x' }; } };
  const done = { name: 'fb', publish: async () => { throw new Error('không được đăng lại'); } };
  const { tick, state } = setup({ tt: 'duyet', luc: Date.now() - 1000, noiDung: 'hi', media: ['https://media.x.vn/a.mp4'], kenh: ['bf:c1', 'fb:1'], ketQua: { 'fb:1': { id: '9' } } }, { 'bf:c1': channel, 'fb:1': done });
  await tick();
  assert.deepEqual(seen[0].media, ['https://media.x.vn/a.mp4']);
  assert.equal(state().tt, 'da-dang');
});

test('scheduler: status trả loi → tt "loi", ghi tên kênh; bài lỗi không đăng lại kênh khác mỗi nhịp', async () => {
  let published = 0;
  const bf = { name: 'tt', publish: async () => ({ id: 'p1', cho: true }), status: async () => ({ loi: 'bị từ chối' }) };
  const fb = { name: 'fb', publish: async () => { published++; return { loi: 'hết hạn token' }; } };
  const { tick, state } = setup({ tt: 'duyet', luc: Date.now() - 1000, noiDung: 'hi', kenh: ['bf:c1', 'fb:1'] }, { 'bf:c1': bf, 'fb:1': fb });
  await tick();   // bf chờ, fb lỗi
  await tick();   // chỉ hỏi lại bf
  assert.equal(state().tt, 'loi');
  assert.match(state().loi, /tt: bị từ chối/);
  assert.equal(published, 1);
});
