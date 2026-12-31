import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createHttp, pendingWrites, ApiError } from '../frontend/src/shared/lib/http.ts';
import { fieldKey, getFieldId, inField, pagesOfField, setFieldId } from '../frontend/src/shared/lib/field.ts';
import { api } from '../frontend/src/dashboard/api.ts';
import { postRequest, nextBestSlot } from '../frontend/src/features/planner/composer/post-request.ts';
import { closestAspect } from '../frontend/src/features/javis/tryon/model.ts';

test('HTTP giữ dữ liệu nhị phân, body false, mã lỗi và thông báo từng dịch vụ', async t => {
  const server = createServer(async (req, res) => {
    if (req.url === '/blob') return res.end(Buffer.from([0, 255, 5]));
    if (req.url === '/echo') {
      for await (const chunk of req) res.write(chunk);
      return res.end();
    }
    if (req.url === '/disconnect') return req.socket.destroy();
    res.writeHead(422);
    res.end(JSON.stringify({ error: req.url === '/Chat' ? 'Chat' : 'Social' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseURL = 'http://127.0.0.1:' + address.port;
  const social = createHttp({ baseURL });
  const chat = createHttp({ baseURL });
  const bytes = await social.request<Uint8Array>({ url: '/blob', responseType: 'arraybuffer' });
  assert.deepEqual([...bytes], [0, 255, 5]);
  assert.equal(await social.json('POST', '/echo', false), false);
  for (const [client, message] of [[social, 'Social'], [chat, 'Chat']] as const) {
    await assert.rejects(client.get('/' + message), e => e instanceof ApiError && e.status === 422 && e.message === message);
  }
  await assert.rejects(social.get('/disconnect'), e => e instanceof ApiError && e.status === 0);
  await assert.rejects(chat.get('/cancel', AbortSignal.abort()), e => !(e instanceof ApiError));
});

/** Máy chủ giả ghi lại headers của từng request. */
async function headerServer(t: { after(fn: () => void): void }) {
  const seen: Record<string, unknown>[] = [];
  const server = createServer((req, res) => { seen.push(req.headers); req.resume(); req.on('end', () => res.end('{}')); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { setFieldId('default'); server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { seen, base: 'http://127.0.0.1:' + address.port };
}

test('request mang mã lĩnh vực lúc bấm; mặc định thì không gửi', async (t) => {
  const { seen, base } = await headerServer(t);
  const client = createHttp({ baseURL: base });
  await client.json('POST', '/a', {});
  assert.equal(seen[0]['x-field-id'], undefined);
  assert.equal(fieldKey('nhap'), 'nhap');
  setFieldId('field_2');
  assert.equal(fieldKey('nhap'), 'nhap:field_2');
  const sent = client.json('POST', '/b', {});
  assert.equal(pendingWrites(), 1);
  setFieldId('default');
  await sent;
  assert.equal(seen[1]['x-field-id'], 'field_2');
  assert.equal(pendingWrites(), 0);
  const read = client.get('/c');
  assert.equal(pendingWrites(), 0, 'đọc không tính là việc đang chạy');
  await read;
  setFieldId('mã lạ\n');
  assert.equal(getFieldId(), 'default', 'mã hỏng không được thành header');
});

test('cùng một lệnh ở hai lĩnh vực là hai lệnh', async (t) => {
  const { seen, base } = await headerServer(t);
  const first = api('POST', base + '/x', { a: 1 });
  setFieldId('field_2');
  const second = api('POST', base + '/x', { a: 1 });
  const again = api('POST', base + '/x', { a: 1 });
  await Promise.all([first, second, again]);
  assert.deepEqual(seen.map((headers) => headers['x-field-id']).sort(), ['field_2', undefined]);
});

test('dòng nhắc chỉ hiện khi đã tải xong và thiếu ngành', async () => {
  const root = path.resolve(import.meta.dirname, '../frontend');
  const vite = await createViteServer({
    root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { needsProfile } = await vite.ssrLoadModule('/src/dashboard/profile-reminder.tsx');
    assert.equal(needsProfile({ loading: true }), false);
    assert.equal(needsProfile({ loading: false, error: 'x' }), false);
    assert.equal(needsProfile({ loading: false, data: {} }), true);
    assert.equal(needsProfile({ loading: false, data: { industry: 'thời trang' } }), false);
  } finally { await vite.close(); }
});

const draft = {
  scope: 'group' as const, format: 'photo' as const, media: [{ name: 'a', type: 'image/png', dataUrl: 'sample' }],
  aiRewrite: true, background: 1, targets: [], category: 'Review', evergreen: true, link: '',
  content: 'Bản nháp', postUrl: '', firstCommentText: ' Mẫu ', firstCommentDelay: '30', at: '',
};
const now = new Date(2026, 5, 1, 10, 50);
test('nơi đăng chỉ còn Page của lĩnh vực; Page chưa gán hoặc chưa từng thấy được đếm riêng', () => {
  const pages = [
    { id: 'p1', name: 'Tour', fieldId: 'default' },
    { id: 'p2', name: 'Váy', fieldId: 'field_2' },
    { id: 'p3', name: 'Mới', fieldId: null },
  ];
  const [p1, p2, p3, p4] = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }];
  const list = [p1, p2, p3, p4];
  assert.deepEqual(pagesOfField(list, pages, 'default', 2), { shown: [p1], unassigned: 2 });
  assert.deepEqual(pagesOfField(list, pages, 'field_2', 2), { shown: [p2], unassigned: 2 });
  assert.deepEqual(pagesOfField(list, pages, 'default', 1), { shown: list, unassigned: 0 });

  const own = (target: { type: string; targetId?: string; actAs?: string }) => inField(target, pages, 'field_2', 2);
  assert.equal(own({ type: 'page', targetId: 'p2' }), true);
  assert.equal(own({ type: 'page', targetId: 'p1' }), false);
  assert.equal(own({ type: 'page', targetId: 'p3' }), false);
  assert.equal(own({ type: 'group', targetId: 'g1', actAs: 'p1' }), false, 'vào nhóm dưới tên Page khác lĩnh vực');
  assert.equal(own({ type: 'group', targetId: 'g1' }), true);
  assert.equal(own({ type: 'profile', targetId: '' }), true);
  assert.equal(inField({ type: 'page', targetId: 'p1' }, pages, 'field_2', 1), true, 'một lĩnh vực thì không lọc');
});

test('composer giữ riêng bản nháp, đăng ngay và hẹn giờ', () => {
  const saved = postRequest(draft, 'draft', now);
  assert.equal(saved.scheduledAt, null);
  assert.equal(saved.status, 'draft');
  assert.deepEqual(saved.firstComment, { text: 'Mẫu', delaySec: 30 });
  assert.equal(saved.aiRewrite, true);
  assert.deepEqual(saved.media, draft.media);
  assert.equal(postRequest(draft, 'now', now).scheduledAt, now.toISOString());
  for (const at of ['', 'bad', now.toISOString()]) assert.throws(() => postRequest({ ...draft, at }, 'sched', now));
  const at = nextBestSlot([11, 19, 19, -1], now);
  assert.equal(at.getHours(), 19);
  assert.equal(postRequest({ ...draft, at: at.toISOString() }, 'sched', now).scheduledAt, at.toISOString());
});

test('chuyển sang bình luận không mang theo tệp, AI nhóm, danh mục hoặc bình luận đầu', () => {
  const result = postRequest({ ...draft, scope: 'comment' }, 'draft', now);
  assert.equal(result.format, 'status');
  assert.equal(result.firstComment, null);
  assert.equal(result.aiRewrite, false);
  assert.deepEqual(result.media, []);
  assert.equal(result.category, '');
  assert.equal(result.evergreen, false);
});

test('thay trang phục nhận diện tỷ lệ ảnh ngang, dọc và kích thước thiếu', () => {
  assert.equal(closestAspect(1920, 1080), '16:9');
  assert.equal(closestAspect(600, 800), '3:4');
  assert.equal(closestAspect(0, 0), '9:16');
});
