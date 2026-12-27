import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// All connections are simulated by intercepted requests.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(5000);
  let directReads = 0, directStarts = 0, qrStarts = 0, qrReads = 0;
  let qrActive = false, added = false;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request();
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    const url = new URL(req.url());
    if (url.pathname === '/api/accounts' && req.method() === 'POST') {
      assert.equal(req.postDataJSON().pending, true);
      added = true;
      return route.fulfill({ status: 201, json: { id: 'a1' } });
    }
    if (url.pathname === '/api/accounts/risk') return route.fulfill({ json: { warnings: [] } });
    if (url.pathname === '/api/login-sessions' && req.method() === 'POST') {
      directStarts++;
      return route.fulfill({ json: { id: 'fake' } });
    }
    if (url.pathname === '/api/login-sessions/fake') {
      directReads++;
      return route.fulfill({ json: { status: directStarts === 1 ? 'error' : 'done', message: directStarts === 1 ? 'Phiên thử lỗi' : 'Đã nối' } });
    }
    if (url.pathname === '/chat-hub/api/zalo/qr') {
      qrStarts++;
      qrActive = true;
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/chat-hub/api/zalo/disconnect') {
      qrActive = false;
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/chat-hub/api/status') {
      if (qrActive) qrReads++;
      return route.fulfill({ json: {
        config: { zalo: {}, zaloOA: {}, telegram: {}, facebook: {} },
        channels: { zalo: qrActive ? 'đang chờ quét QR' : 'chưa nối', zalo2: 'chưa nối', zalo3: 'chưa nối' },
        webhook: { origin: "http://localhost", zaloOA: "/zalo", facebook: "/facebook", woocommerce: "/woocommerce" },
        qrByAccount: qrActive ? { zalo: 'data:image/png;base64,AA==' } : {}, documents: [], unreadTotal: 0,
      } });
    }
    if (url.pathname === '/api/state') return route.fulfill({ json: { accounts: added ? [{ id: 'a1', platform: 'tiktok', label: 'Shop', status: 'unknown', cookieNames: [] }] : [], jobs: [], stats: {}, bridge: { queued: 0 }, settings: {}, platforms: [{ platform: 'tiktok', label: 'TikTok' }], posts: [], logs: [] } });
    if (url.pathname === '/api/inbox') return route.fulfill({ json: { items: [], accounts: [] } });
    if (url.pathname === '/api/customer-care') return route.fulfill({ json: { mode: 'review', pending: 0 } });
    return route.fulfill({ json: {} });
  });
  await page.goto('http://localhost/');
  await page.getByLabel('Thêm kênh', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Thêm', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(directStarts, 0, 'thêm tài khoản không được mở trình duyệt');

  await page.goto('http://localhost/setup/accounts');
  const login = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await login.click();
  await page.getByText('Phiên thử lỗi').waitFor();
  await login.click();
  await page.getByText('Đã nối').waitFor();
  assert.equal(directReads, 2);
  assert.equal(directStarts, 2);

  await page.goto('http://localhost/inbox/connections');
  await page.getByText('Tôi hiểu rủi ro', { exact: true }).click();
  const show = page.getByRole('button', { name: 'Hiện mã QR' });
  await show.click();
  await page.getByAltText('Mã QR đăng nhập Zalo').waitFor();
  assert.ok(await show.isDisabled());
  page.once('dialog', prompt => prompt.accept());
  await page.getByRole('button', { name: 'Ngắt', exact: true }).click();
  await page.getByAltText('Mã QR đăng nhập Zalo').waitFor({ state: 'hidden' });
  const before = qrReads;
  await page.waitForTimeout(2300);
  assert.equal(qrReads, before);
  assert.equal(qrStarts, 1);
  assert.deepEqual(errors, []);
  console.log('Passed add-then-login, login error/retry, QR cancellation and poll cleanup');
} finally {
  await browser.close();
}
