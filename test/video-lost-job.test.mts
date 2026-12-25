import assert from 'node:assert/strict';
import { test } from 'node:test';

const { readRenderJob } = await import('../frontend/src/features/video-studio/job-lost.ts');

test('backend khởi động lại (404): việc kết thúc bằng lỗi để giao diện thôi báo đang xuất', async () => {
  const job = await readRenderJob(Promise.reject(Object.assign(new Error('Không có việc này'), { status: 404 })));
  assert.equal(job.trangThai, 'loi');
  assert.match(job.loi ?? '', /khởi động lại/);
});

test('lỗi mạng tạm thời vẫn là lỗi để lần hỏi sau thử lại; việc còn đó thì trả nguyên', async () => {
  for (const status of [0, 500, 503]) {
    await assert.rejects(readRenderJob(Promise.reject(Object.assign(new Error('mạng'), { status }))), /mạng/);
  }
  const running = { trangThai: 'dang-chay' as const, nhatKy: [] };
  assert.equal(await readRenderJob(Promise.resolve(running)), running);
});
