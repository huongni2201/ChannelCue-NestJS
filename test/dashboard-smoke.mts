import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// Run after build:frontend. All requests stay inside the browser fixture.
const platforms = ['facebook', 'tiktok', 'instagram', 'telegram', 'youtube', 'zalo'];
const accounts = [
  ...platforms.map(platform => ({ id: platform, platform, label: platform, status: 'ok' })),
  { id: 'broken-photo', platform: 'facebook', label: 'Ảnh lỗi', picture: '/broken-photo.svg' },
  { id: 'valid-photo', platform: 'facebook', label: 'Ảnh riêng', picture: '/profile-photo.svg' },
  { id: 'other', platform: 'other', label: 'Kênh khác' },
];

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(3000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const at = '2026-12-19T06:30:00.000Z';
  let health = 'ok';
  let showChannels = false;
  let profile: unknown = null;
  let writes = 0;
  await page.route('**/*', route => {
    const req = route.request();
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    const path = new URL(req.url()).pathname;
    if (path === '/broken-photo.svg') return route.fulfill({ status: 404 });
    if (path === '/profile-photo.svg') return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="purple"/></svg>',
    });
    if (path === '/chat-hub/api/business-profile') {
      const data = req.postDataJSON();
      writes++;
      profile = data.remove ? null : data;
    }
    const json = path === '/api/state' ? {
      accounts: showChannels ? accounts : [{ id: 'a', platform: 'facebook', label: 'Demo', health: { status: health, checkedAt: new Date().toISOString() } }],
      jobs: [], settings: {}, platforms: [], stats: { recent: [] }, bridge: { queued: 0 }, logs: [{ id: 'demo', at, level: 'info', message: 'Đã tải lịch' }], posts: [],
    } : path === '/api/inbox' ? { items: [], accounts: [] } : path === '/api/customer-care' ? { mode: 'review', pending: 2 } : path === '/chat-hub/api/status' ? {
      config: { zalo: {}, zaloOA: {}, telegram: {}, facebook: {}, businessProfile: profile }, channels: {},
    } : {};
    return route.fulfill({ json });
  });
  await page.goto('http://localhost/');
  const menu = page.getByLabel('Đi đến trang');
  await page.getByText(/Facebook hoạt động bình thường/).waitFor();
  const localTime = new Date(at).toLocaleTimeString('vi-VN', { hour12: false });
  await page.getByText(localTime, { exact: true }).waitFor();
  health = 'checkpoint';
  await page.getByLabel('Làm mới dữ liệu').click();
  await page.getByText('Cảnh báo tài khoản Facebook').waitFor();
  await menu.selectOption('calendar');
  await page.getByText('Chưa có bài', { exact: true }).first().waitFor();
  await page.getByLabel('Sau', { exact: true }).click();
  await page.getByRole('button', { name: 'Hôm nay', exact: true }).click();
  await menu.selectOption('business-profile');
  const fields = page.locator('fieldset input');
  await fields.first().fill('Gỗ');
  await fields.nth(1).fill('Nội thất');
  const keywords = page.locator('fieldset textarea').first();
  await keywords.fill(Array(11).fill('bàn').join('\n'));
  const save = page.getByRole('button', { name: 'Lưu hồ sơ' });
  assert.ok(await save.isDisabled());
  await keywords.fill('bàn');
  await save.click();
  await page.getByText('Đã lưu hồ sơ doanh nghiệp').waitFor();
  await page.reload();
  await fields.first().waitFor();
  assert.equal(await fields.first().inputValue(), 'Gỗ');
  const remove = page.getByRole('button', { name: 'Xoá hồ sơ' });
  page.once('dialog', dialog => dialog.dismiss());
  await remove.click();
  assert.equal(writes, 1);
  page.once('dialog', dialog => dialog.accept());
  await remove.click();
  await remove.waitFor({ state: 'detached' });
  assert.equal(writes, 2);
  assert.equal(profile, null);
  await menu.selectOption('video-studio');
  await page.getByRole('heading', { name: 'Dựng video' }).first().waitFor();
  const top = await page.locator('main').first().evaluate(el => el.getBoundingClientRect().top);
  assert.ok(top < 100, 'Mobile main top = ' + top);
  await page.goBack();
  await fields.first().waitFor();
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.getByRole('navigation').getByRole('button', { name: 'Hôm nay' }).click();
  await page.getByRole('tab', { name: 'Tổng quan' }).click();
  await page.getByText('Cảnh báo tài khoản Facebook').waitFor();

  showChannels = true;
  await page.getByLabel('Làm mới dữ liệu').click();
  const sidebar = page.locator('aside');
  const readLogo = async (label: string) => {
    const row = sidebar.getByRole('button', { name: label, exact: true });
    return row.evaluate(async element => {
      const logo = element.querySelector<HTMLImageElement>('img[src^="data:image/"]');
      if (!logo) return null;
      await logo.decode();
      return { src: logo.getAttribute('src'), width: logo.getBoundingClientRect().width };
    });
  };
  const logos = new Set<string>();
  for (const platform of platforms) {
    const logo = await readLogo(platform);
    assert.ok(logo?.src, `${platform} có logo được đóng gói cùng dashboard`);
    assert.equal(logo.width, 36, platform);
    logos.add(logo.src);
  }
  assert.equal(logos.size, platforms.length);
  await sidebar.getByRole('button', { name: 'Ảnh lỗi', exact: true })
    .locator('img[src="/broken-photo.svg"]').waitFor({ state: 'detached' });
  assert.deepEqual(await readLogo('Ảnh lỗi'), await readLogo('facebook'));
  const profilePhoto = sidebar.getByRole('button', { name: 'Ảnh riêng', exact: true }).locator('img[src="/profile-photo.svg"]');
  assert.equal(await readLogo('Ảnh riêng'), null);
  await profilePhoto.evaluate((image: HTMLImageElement) => image.decode());
  await sidebar.getByRole('button', { name: /Kênh khác/ }).getByText('K', { exact: true }).waitFor();
  await sidebar.getByRole('button', { name: 'facebook', exact: true }).click();
  await page.getByRole('dialog').getByText('facebook', { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log('Dashboard smoke passed, mobile main top =', top);
} finally {
  await browser.close();
}
