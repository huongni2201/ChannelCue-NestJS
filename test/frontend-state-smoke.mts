import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// Only local fixtures. Even the simulated write requests are intercepted.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(3500);
  const errors: string[] = [];
  const scans: string[] = [];
  let packsFailed = true;
  let libraryAttempts = 0;
  let draftWrites = 0;
  let polls = 0;
  let care = 'duyet';
  let inboxReads = 0;
  let unread = true;
  let blockCare = false;
  const waiting = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    if (path === '/api/state') return route.fulfill({ json: {
      accounts: ['A', 'B'].map(id => ({ id, label: 'Tài khoản ' + id, platform: 'facebook' })),
      jobs: [], logs: [], settings: {}, stats: {}, bridge: { queued: 0 }, platforms: [], posts: [],
    } });
    if (path === '/api/inbox') {
      inboxReads++;
      return route.fulfill({ json: {
        accounts: [{ id: 'A', label: 'Demo', platform: 'facebook' }],
        items: [{ id: 'one', accountId: 'A', platform: 'facebook', author: 'Khách mẫu', kind: 'message', status: unread ? 'new' : 'read', text: 'Xin chào' }],
      } });
    }
    if (path === '/api/inbox/one' && req.method() === 'PATCH') {
      unread = false;
      return route.fulfill({ json: {} });
    }
    if (path === '/api/ops' && packsFailed) return route.fulfill({ status: 503, json: { error: 'Lỗi danh mục' } });
    if (path === '/api/cham-soc') {
      if (req.method() === 'POST') care = req.postDataJSON().mode;
      const mode = care;
      if (blockCare && req.method() === 'GET') {
        blockCare = false;
        waiting.resolve();
        await release.promise;
      }
      return route.fulfill({ json: { mode, pending: 0, label: mode } });
    }
    if (path.endsWith('/destinations')) {
      if (!url.searchParams.has('cached')) scans.push(path);
      return route.fulfill({ json: { pages: [{ id: 'p', name: path.includes('/A/') ? 'Trang đầu' : 'Trang sau' }] } });
    }
    if (path === '/api/analytics/best-time') {
      return route.fulfill({ json: { hours: url.searchParams.get('account') === 'A' ? [8] : [16], source: 'data' } });
    }
    if (path === '/api/posts' && req.method() === 'POST') {
      draftWrites++;
      return route.fulfill({ status: 400, json: { error: 'Không lưu được bản nháp mẫu' } });
    }
    if (path === '/api/tryon/library') {
      if (++libraryAttempts === 1) return route.fulfill({ status: 503, json: { error: 'Thư viện tạm dừng' } });
      return route.fulfill({ json: [{ url: '/sample.png', kind: 'model', label: 'Ảnh mẫu' }] });
    }
    if (path === '/api/tryon') {
      polls++;
      if (polls === 2) return route.fulfill({ status: 503, json: { error: 'Mất kết nối tạm thời' } });
      return route.fulfill({ json: {
        jobs: [{ id: 'job1', status: polls < 3 ? 'running' : 'error', error: 'Kết quả mô phỏng', createdAt: new Date().toISOString() }],
        status: { ready: false, providers: [] }, defaultPrompt: '',
      } });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto('http://localhost/');
  await page.getByText('Không tải được danh sách tính năng.').waitFor();
  await page.getByText('Kênh (2)').waitFor();
  packsFailed = false;
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await page.getByText('Không tải được danh sách tính năng.').waitFor({ state: 'hidden' });
  blockCare = true;
  await page.getByLabel('Làm mới dữ liệu').click();
  await Promise.race([waiting.promise, page.waitForTimeout(2000).then(() => { throw new Error('Missing refresh'); })]);
  const manual = page.getByRole('radio', { name: 'Tự tay' });
  await manual.click();
  await page.getByText(/Đã chuyển sang/).waitFor();
  release.resolve();
  await page.waitForTimeout(100);
  assert.equal(await manual.getAttribute('aria-checked'), 'true');

  const before = inboxReads;
  await page.getByRole('navigation').getByRole('button', { name: /Hộp thư/ }).click();
  await page.getByText('Khách mẫu', { exact: true }).first().click();
  assert.equal(inboxReads, before);
  const mark = page.getByRole('button', { name: /Đã xem/ });
  await mark.click();
  await mark.waitFor({ state: 'hidden' });
  assert.equal(inboxReads, before + 1);
  assert.equal(await page.getByRole('navigation').getByLabel('1 mục mới').count(), 0);

  await page.goto('http://localhost/post/facebook');
  await page.getByText('Trang đầu', { exact: true }).first().waitFor();
  await page.getByText(/Giờ vàng: 8h/).waitFor();
  await page.locator('main').getByRole('button', { name: 'Tài khoản B' }).first().click();
  await page.getByText('Trang sau', { exact: true }).first().waitFor();
  await page.getByText(/Giờ vàng: 16h/).waitFor();
  assert.deepEqual(scans, []);
  const content = page.getByPlaceholder('Bạn muốn chia sẻ điều gì?');
  await content.fill('Nội dung cần giữ');
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await page.getByText('Không lưu được bản nháp mẫu').waitFor();
  assert.equal(await content.inputValue(), 'Nội dung cần giữ');
  assert.equal(draftWrites, 1);

  await page.goto('http://localhost/try-on');
  await page.getByRole('button', { name: 'Thư viện', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/Thư viện tạm dừng/).waitFor();
  await dialog.getByRole('button', { name: 'Thử lại' }).click();
  await dialog.getByText('Ảnh mẫu').click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText(/Mất kết nối tạm thời/).waitFor({ timeout: 7500 });
  await page.getByText('Kết quả mô phỏng').waitFor({ timeout: 7500 });
  assert.equal(polls, 3);
  assert.deepEqual(errors, []);
  console.log('Passed dashboard refresh race, independent error recovery, account change, failed draft save and try-on polling');
} finally {
  await browser.close();
}
