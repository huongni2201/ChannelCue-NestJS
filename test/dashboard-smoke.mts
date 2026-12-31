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
  const travel = { id: 'default', name: 'Du lịch', tiktok: '', brief: '', persona: '' };
  const fashion = { id: 'field_2', name: 'Thời trang', tiktok: '', brief: '', persona: '' };
  let fieldList: (typeof travel)[] = [travel];
  let finishWrite = () => {};
  let pageList: { id: string; name: string; fieldId: string | null }[] = [];
  let posts: unknown[] = [];
  let planTarget: { accountId: string; targetId: string; targetName: string } | null = null;
  const planWrites: unknown[] = [];
  let pending: { id: string }[] = [];
  const approved: string[] = [];
  const card = (id: string, fieldId: string, manual: { channel: string }[] = []) => ({ id, kind: 'post', title: 'Bài chờ duyệt', text: 'Nội dung ' + id, fieldId, approvable: true, editable: true, manual });
  const assigned: [string, unknown][] = [];
  let fieldsDown = false;
  const job = { id: 'job_1', kind: 'image', status: 'done', url: '/media/gia-lap.png', model: 'thử', prompt: 'ảnh thử', createdAt: '2026-12-30T01:00:00Z' };
  await page.route('**/*', async route => {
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
    if (path === '/api/fields') {
      if (fieldsDown) return route.fulfill({ status: 500, json: { error: 'lỗi giả' } });
      if (req.method() !== 'POST') return route.fulfill({ json: { fields: fieldList, pages: pageList } });
      const field = { ...travel, id: 'field_3', name: req.postDataJSON().name };
      fieldList = [...fieldList, field];
      return route.fulfill({ json: field });
    }
    if (path.startsWith('/api/fields/') && req.method() === 'DELETE') {
      fieldList = fieldList.filter(field => path !== '/api/fields/' + field.id);
      return route.fulfill({ json: { ok: true } });
    }
    if (path.startsWith('/api/fields/pages/') && req.method() === 'PATCH') {
      const id = path.slice('/api/fields/pages/'.length);
      const { fieldId } = req.postDataJSON();
      assigned.push([id, fieldId]);
      pageList = pageList.map(p => (p.id === id ? { ...p, fieldId } : p));
      return route.fulfill({ json: { ok: true } });
    }
    if (/^\/api\/accounts\/[^/]+\/destinations$/.test(path)) return route.fulfill({ json: { pages: pageList.map(({ id, name }) => ({ id, name })), groups: [], instagram: [] } });
    if (path === '/api/approvals') return route.fulfill({ json: { items: pending, mode: 'review', label: 'Duyệt tay' } });
    const decided = /^\/api\/approvals\/([^/]+)\/ok$/.exec(path);
    if (decided) {
      const id = decodeURIComponent(decided[1]);
      approved.push(id);
      pending = pending.filter(item => item.id !== id);
      return route.fulfill({ json: { ok: true } });
    }
    const post = posts.find(p => path === '/api/posts/' + (p as { id: string }).id);
    if (post) return route.fulfill({ json: post });
    if (path === '/api/ideas' || path === '/api/ideas/results' || path === '/api/evergreen/slots') return route.fulfill({ json: [] });
    if (path === '/api/page-plan') {
      if (req.method() === 'PATCH') { planWrites.push(req.postDataJSON()); planTarget = null; }
      return route.fulfill({ json: { enabled: false, images: 1, target: planTarget, coveredUntil: null } });
    }
    if (path === '/api/business') return route.fulfill({ json: profile ?? {} });
    if (path === '/api/research') return route.fulfill({ json: [] });
    if (path === '/api/studio') return route.fulfill({ json: [job] });
    if (path === '/api/brain') return route.fulfill({ json: { chatNotes: { shared: 0, total: 0 }, notes: [], writes: [], chatbot: { autoSuggest: false, persona: '' } } });
    // Giữ lượt viết đang chạy cho tới khi bài kiểm xong phần đổi lĩnh vực.
    if (path === '/api/write') await new Promise<void>(done => { finishWrite = done; });
    const json = path === '/api/state' ? {
      accounts: showChannels ? accounts : [{ id: 'a', platform: 'facebook', label: 'Demo', health: { status: health, checkedAt: new Date().toISOString() } }],
      jobs: [], settings: {}, platforms: [], stats: { recent: [] }, bridge: { queued: 0 }, logs: [{ id: 'demo', at, level: 'info', message: 'Đã tải lịch' }], posts,
    } : path === '/api/inbox' ? { items: [], accounts: [] } : path === '/api/customer-care' ? { mode: 'review', pending: 2 } : path === '/chat-hub/api/status' ? {
      config: { zalo: {}, zaloOA: {}, telegram: {}, facebook: {}, businessProfile: profile }, channels: {},
    } : {};
    return route.fulfill({ json });
  });
  await page.goto('http://localhost/');
  const menu = page.getByLabel('Đi đến trang');
  await page.getByText(/Facebook hoạt động bình thường/).waitFor();
  const picker = page.getByLabel('Lĩnh vực', { exact: true });
  assert.equal(await picker.count(), 0, 'một lĩnh vực thì không có nút chọn');
  const localTime = new Date(at).toLocaleTimeString('vi-VN', { hour12: false });
  await page.getByText(localTime, { exact: true }).waitFor();
  health = 'checkpoint';
  await page.getByLabel('Làm mới dữ liệu').click();
  await page.getByText('Cảnh báo tài khoản Facebook').waitFor();
  await menu.selectOption('calendar');
  await page.getByText('Chưa có bài', { exact: true }).first().waitFor();
  const fieldFilter = page.getByLabel('Lọc theo lĩnh vực');
  const tag = (name: string) => page.locator('main span').filter({ hasText: new RegExp(`^${name}$`) });
  assert.equal(await fieldFilter.count(), 0, 'một lĩnh vực thì không có bộ lọc');
  pending = [card('po:t1', 'default')];
  await menu.selectOption('approvals');
  await page.getByRole('button', { name: 'Duyệt & gửi' }).waitFor();
  assert.equal(await fieldFilter.count(), 0);
  assert.equal(await tag('Du lịch').count(), 0, 'một lĩnh vực thì không nhãn');
  pending = [];
  await menu.selectOption('calendar');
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

  // Hồ sơ trống: dòng nhắc ở Viết bài và Tạo video, lưu hồ sơ rồi thì mất.
  showChannels = false;
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('http://localhost/');
  const reminder = page.getByText('AI chưa biết lĩnh vực này bán gì nên dễ viết chung chung.');
  await menu.selectOption('jv-write');
  await reminder.waitFor();
  await menu.selectOption('video-studio');
  await page.getByRole('link', { name: 'Tạo video' }).click();
  await reminder.waitFor();
  await page.getByRole('button', { name: 'Điền hồ sơ' }).click();
  await fields.first().fill('Gỗ');
  await fields.nth(1).fill('Nội thất');
  await save.click();
  await page.getByText('Đã lưu hồ sơ doanh nghiệp').waitFor();
  await menu.selectOption('video-studio');
  await page.getByText(/Bước 1 · Ảnh/).waitFor();
  await reminder.waitFor({ state: 'detached' });

  // Hai lĩnh vực: có nút chọn, chọn xong thì request mang mã, việc đang chạy thì hỏi trước.
  fieldList = [travel, fashion];
  await page.reload();
  await picker.waitFor();
  await menu.selectOption('jv-write');
  const pickImage = page.getByRole('checkbox', { name: 'chọn' });
  await pickImage.check();
  await page.getByLabel('Chủ đề bài viết').fill('Váy hè');
  const writing = page.waitForRequest(req => req.url().endsWith('/api/write'));
  await page.getByRole('button', { name: 'Viết bằng AI' }).click();
  await writing;
  let asked = '';
  page.once('dialog', dialog => { asked = dialog.message(); void dialog.dismiss(); });
  await picker.selectOption('field_2');
  assert.match(asked, /Đang có việc AI chạy/);
  assert.equal(await picker.inputValue(), 'default');
  finishWrite();
  await page.getByText('Đã viết xong').waitFor();
  await menu.selectOption('business-profile');
  const sent = page.waitForRequest(req => req.url().endsWith('/chat-hub/api/status') && req.headers()['x-field-id'] === 'field_2');
  await picker.selectOption('field_2');
  await sent;
  await page.getByLabel('Mô tả thêm cho AI').waitFor();

  // Ảnh chọn ở lĩnh vực này không theo sang lĩnh vực khác.
  await menu.selectOption('jv-write');
  await pickImage.waitFor();
  assert.equal(await pickImage.isChecked(), false);

  // Xoá lĩnh vực khi AI còn đang chạy thì hộp xác nhận phải nói.
  await page.getByLabel('Chủ đề bài viết').fill('Váy thu');
  const stillWriting = page.waitForRequest(req => req.url().endsWith('/api/write'));
  await page.getByRole('button', { name: 'Viết bằng AI' }).click();
  await stillWriting;
  await menu.selectOption('business-profile');
  let warned = '';
  page.once('dialog', dialog => { warned = dialog.message(); void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Xoá lĩnh vực' }).click();
  assert.match(warned, /Đang có việc AI chạy/);
  finishWrite();
  await page.getByText('Đã viết xong').last().waitFor();

  // Xoá lĩnh vực đang chọn thì về mặc định; thêm lĩnh vực thì chuyển sang lĩnh vực mới.
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Xoá lĩnh vực' }).click();
  await picker.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => localStorage.getItem('channelcue.field')), 'default');
  await page.getByLabel('Tên lĩnh vực mới').fill('Mỹ phẩm');
  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await picker.waitFor();
  assert.equal(await picker.inputValue(), 'field_3');

  // Trình duyệt còn nhớ lĩnh vực đã xoá: trang vẫn mở và về mặc định.
  await page.evaluate(() => localStorage.setItem('channelcue.field', 'da-xoa'));
  await page.reload();
  await picker.waitFor();
  assert.equal(await picker.inputValue(), 'default');
  assert.equal(await page.evaluate(() => localStorage.getItem('channelcue.field')), 'default');

  // Gán Page: ô chọn nơi đăng chỉ hiện Page của lĩnh vực; bài cũ giữ Page của lĩnh vực nó.
  fieldList = [travel, fashion];
  pageList = [
    { id: 'p1', name: 'Trang Du lịch', fieldId: 'default' },
    { id: 'p2', name: 'Trang Váy', fieldId: 'field_2' },
    { id: 'p3', name: 'Trang Mới', fieldId: null },
  ];
  posts = [{
    id: 'post_old', kind: 'post', format: 'status', link: '', background: 0, content: 'Tour Đà Nẵng', media: [], postUrl: '', status: 'scheduled',
    scheduledAt: new Date().toISOString(), targets: [{ accountId: 'a', type: 'page', targetId: 'p1', targetName: 'Trang Du lịch' }],
  }];
  await page.evaluate(() => { localStorage.setItem('channelcue.field', 'field_2'); sessionStorage.clear(); });
  await page.reload();
  await picker.waitFor();
  const unassignedNote = page.getByText('Còn 1 Page chưa gán lĩnh vực');
  const target = (name: string) => page.getByRole('checkbox', { name, exact: true });
  await menu.selectOption('post-facebook');
  await target('Trang Váy').waitFor();
  assert.equal(await target('Trang Du lịch').count(), 0);
  assert.equal(await target('Trang Mới').count(), 0);
  await unassignedNote.waitFor();
  await menu.selectOption('calendar');
  await page.getByRole('button', { name: /Tour Đà Nẵng/ }).click();
  await target('Trang Du lịch').waitFor();
  assert.equal(await target('Trang Du lịch').isChecked(), true);
  assert.equal(await target('Trang Váy').count(), 0);

  planTarget = { accountId: 'a', targetId: 'p2', targetName: 'Trang Váy' };
  await menu.selectOption('ideas');
  // Page đang trong lịch thì không đổi lĩnh vực được, nên phải có đường gỡ ra.
  const dropPlanned = page.getByRole('button', { name: 'Bỏ Page khỏi lịch' });
  await dropPlanned.click();
  await dropPlanned.waitFor({ state: 'detached' });
  assert.deepEqual(planWrites, [{ target: null, enabled: false }]);
  const planPage = page.locator('label').filter({ hasText: /^Page/ }).locator('select');
  await planPage.locator('option', { hasText: 'Trang Váy' }).waitFor({ state: 'attached' });
  assert.deepEqual(await planPage.locator('option').allTextContents(), ['Chọn Page', 'Trang Váy']);

  await menu.selectOption('calendar');
  await page.getByRole('button', { name: 'Kho Evergreen' }).click();
  const evergreen = page.getByLabel('Nơi đăng Evergreen');
  await evergreen.locator('option', { hasText: 'Trang Váy' }).waitFor({ state: 'attached' });
  const places = (await evergreen.locator('option').allTextContents()).filter(text => text.startsWith('Trang ·'));
  assert.deepEqual(places, ['Trang · Trang Du lịch', 'Trang · Trang Váy'], 'khung đăng lại hiện mọi Page đã gán');

  await menu.selectOption('post-facebook');
  await page.getByRole('button', { name: 'Gán ở Hồ sơ' }).click();
  await page.getByText('Chưa gán: chưa đăng được, bot chưa trả lời').waitFor();
  const owners = page.getByRole('combobox', { name: /^Lĩnh vực của / });
  assert.equal(await owners.first().getAttribute('aria-label'), 'Lĩnh vực của Trang Mới', 'Page chưa gán đứng đầu');
  await owners.first().selectOption('field_2');
  await page.getByText('Chưa gán: chưa đăng được, bot chưa trả lời').waitFor({ state: 'detached' });
  assert.deepEqual(assigned, [['p3', 'field_2']]);
  await menu.selectOption('post-facebook');
  await target('Trang Mới').waitFor();
  assert.equal(await unassignedNote.count(), 0);

  // Nhãn và bộ lọc lĩnh vực: bộ lọc là của màn, mặc định Tất cả dù đầu trang đang chọn Thời trang.
  fieldList = [travel, { ...fashion, tiktok: 'macdep' }];
  pending = [card('po:t1', 'default'), card('po:f1', 'field_2', [{ channel: 'tiktok' }]), card('po:f2', 'field_2')];
  // Đặt ở ô muộn nhất, cột phải nhất: chỗ dễ đẩy phần tử ra ngoài khung cuộn của lịch.
  const sunday = new Date();
  sunday.setDate(sunday.getDate() + ((7 - sunday.getDay()) % 7));
  sunday.setHours(23, 0, 0, 0);
  posts = [...posts, { ...(posts[0] as object), id: 'post_new', content: 'Váy linen', fieldId: 'field_2', scheduledAt: sunday.toISOString() }];
  await page.reload();
  await picker.waitFor();
  assert.equal(await picker.inputValue(), 'field_2');
  await menu.selectOption('approvals');
  await page.getByRole('button', { name: 'Duyệt tất cả (3)' }).waitFor();
  assert.equal(await fieldFilter.inputValue(), 'all');
  assert.equal(await tag('Du lịch').count(), 1);
  assert.equal(await tag('Thời trang').count(), 2);
  assert.match(await page.getByRole('region', { name: 'TikTok' }).innerText(), /TikTok\s*·\s*@macdep/);
  await fieldFilter.selectOption('field_2');
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Duyệt tất cả (2)' }).click();
  await page.getByText('Không có gì chờ duyệt ở lĩnh vực này.').waitFor();
  assert.deepEqual(approved, ['po:f1', 'po:f2'], 'chỉ gửi bài đang hiện');
  await fieldFilter.selectOption('all');
  await page.getByText('Bài chờ duyệt').waitFor();

  await menu.selectOption('calendar');
  const tour = page.getByRole('button', { name: /Tour Đà Nẵng/ });
  const dress = page.getByRole('button', { name: /Váy linen/ });
  await dress.waitFor();
  assert.equal(await tour.locator('span', { hasText: /^Du lịch$/ }).count(), 1);
  assert.equal(await dress.locator('span', { hasText: /^Thời trang$/ }).count(), 1);
  // Ô tuần và tháng hẹp: nhãn viết tắt, không được tràn ra ngoài ô.
  await page.setViewportSize({ width: 1366, height: 800 });
  for (const view of ['Tuần', 'Tháng']) {
    await page.getByRole('tab', { name: view }).click();
    await dress.getByText('TT', { exact: true }).waitFor();
    for (const chip of [tour, dress]) assert.ok(await chip.evaluate(el => el.scrollWidth <= el.clientWidth), `${view}: thẻ bài tràn ô`);
    // Khung cuộn của trang không được dài thêm: chỉ lịch bên trong mới cuộn.
    assert.ok(await page.locator('main div.flex-1.overflow-auto').first().evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth), `${view}: trang cuộn vào khoảng trống`);
  }
  await page.getByRole('tab', { name: 'Danh sách' }).click();
  await page.setViewportSize({ width: 390, height: 800 });
  await fieldFilter.selectOption('field_2');
  await tour.waitFor({ state: 'detached' });
  await dress.waitFor();
  await menu.selectOption('business-profile');
  pageList = [];
  posts = [];
  await menu.selectOption('business-profile');

  // Không tải được danh sách: thẻ không cho ghi, kẻo tên và TikTok giữ chỗ đè lên dữ liệu thật.
  fieldsDown = true;
  for (const remembered of ['default', 'field_3']) {
    await page.evaluate(id => localStorage.setItem('channelcue.field', id), remembered);
    await page.reload();
    await page.getByText('Không tải được danh sách lĩnh vực nên chưa sửa được ở đây.').waitFor();
    for (const name of ['Lưu lĩnh vực', 'Thêm', 'Xoá lĩnh vực']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0, remembered + ': ' + name);
  }
  assert.deepEqual(errors, []);
  console.log('Dashboard smoke passed, mobile main top =', top);
} finally {
  await browser.close();
}
