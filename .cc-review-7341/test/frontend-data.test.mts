import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHttp, ApiError } from '../frontend/src/shared/lib/http.ts';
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
    res.end(JSON.stringify({ error: 'Social', loi: 'Chat' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseURL = 'http://127.0.0.1:' + address.port;
  const social = createHttp({ baseURL, errorField: 'error' });
  const chat = createHttp({ baseURL, errorField: 'loi' });
  const bytes = await social.request<Uint8Array>({ url: '/blob', responseType: 'arraybuffer' });
  assert.deepEqual([...bytes], [0, 255, 5]);
  assert.equal(await social.json('POST', '/echo', false), false);
  for (const [client, message] of [[social, 'Social'], [chat, 'Chat']] as const) {
    await assert.rejects(client.get('/fail'), e => e instanceof ApiError && e.status === 422 && e.message === message);
  }
  await assert.rejects(social.get('/disconnect'), e => e instanceof ApiError && e.status === 0);
  await assert.rejects(chat.get('/cancel', AbortSignal.abort()), e => !(e instanceof ApiError));
});

const draft = {
  scope: 'group' as const, format: 'photo' as const, media: [{ name: 'a', type: 'image/png', dataUrl: 'sample' }],
  aiRewrite: true, background: 1, targets: [], category: 'Review', evergreen: true, link: '',
  content: 'Bản nháp', postUrl: '', firstCommentText: ' Mẫu ', firstCommentDelay: '30', at: '',
};
const now = new Date(2026, 5, 1, 10, 50);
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
