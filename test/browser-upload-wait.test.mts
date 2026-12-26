import assert from 'node:assert/strict';
import { test } from 'node:test';

const { uploadWaitMs, waitUntilEnabled, submitComposer } = await import('../dist/backend/modules/social/social/browser.js');

const button = (disabledTimes: number) => {
  let left = disabledTimes;
  return { getAttribute: async (name: string) => (name === 'aria-disabled' && left-- > 0 ? 'true' : null) };
};

test('thời gian chờ tải lên tăng theo dung lượng, từ 90 giây đến 30 phút', () => {
  assert.equal(uploadWaitMs(0), 90_000);
  assert.equal(uploadWaitMs(100 * 1024 * 1024), 512_000);
  assert.equal(uploadWaitMs(1024 ** 3), 30 * 60_000);
});

test('nút mờ ba lần rồi sáng thì chờ đúng ba nhịp', async () => {
  const waits: number[] = [];
  await waitUntilEnabled(button(3), 60_000, async (ms) => { waits.push(ms); });
  assert.deepEqual(waits, [2000, 2000, 2000]);
});

test('nút mờ quá lâu thì báo Facebook chưa nhận xong', async () => {
  let waits = 0;
  await assert.rejects(waitUntilEnabled(button(1000), 5_000, async () => { waits++; }), /Facebook chưa nhận xong ảnh\/video/);
  assert.equal(waits, 3);
});

test('nút biến mất giữa lúc chờ (bài đã gửi xong) thì không báo lỗi', async () => {
  let calls = 0;
  const gone = { getAttribute: async () => { if (++calls > 2) throw new Error('Timeout: nút không còn'); return 'true'; } };
  await waitUntilEnabled(gone, 60_000, async () => {});
  assert.equal(calls, 3);
});

test('nút Đăng cuối mờ quá lâu sau khi đã bấm: báo chưa rõ đã lên chưa', async () => {
  const locator: Record<string, unknown> = { click: async () => {}, waitFor: async () => {}, isVisible: async () => true, getAttribute: async () => 'true' };
  for (const name of ['getByRole', 'filter', 'first', 'last']) locator[name] = () => locator;
  await assert.rejects(submitComposer({ shot: async () => 'x.png' } as never, locator as never, locator as never, 0),
    (e: { unsure?: boolean }) => e.unsure === true);
});

test('Facebook chèn hộp «Thêm nút WhatsApp» sau khi bấm Đăng: bấm «Lúc khác» rồi mới coi là đã gửi', async () => {
  let upsell = true;
  const page: any = { click: async () => {}, waitFor: async () => { throw new Error('hết giờ'); }, isVisible: async () => false };
  const later = { isVisible: async () => upsell, click: async () => { upsell = false; }, last: () => later };
  page.getByRole = (_role: string, options?: { name: RegExp }) => (options?.name.test('Lúc khác') ? later : page);
  for (const name of ['filter', 'first', 'last']) page[name] = () => page;
  await submitComposer({ shot: async () => 'x.png' } as never, page, page, 5_000);
  assert.equal(upsell, false);
});
