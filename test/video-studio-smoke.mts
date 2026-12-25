// Trang Dựng video trên bản build thật (cần `npm run build:web`), mọi API đều giả.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let script = Promise.withResolvers<void>();
  let jobLost = false;
  let polls = 0;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    if (path === '/video-studio/machine') return route.fulfill({ json: {
      folder: '', browserAI: { ready: true, provider: 'fake', problem: '' },
      capabilities: { scriptAI: true, aiImage: false, videoAi: false, exportVideo: true },
    } });
    if (path === '/video-studio/providers') return route.fulfill({ json: { enabled: false, providers: [] } });
    if (path === '/video-studio/create/script') {
      await script.promise;
      return route.fulfill({ json: { hook: 'Hook của AI', body: 'Thân của AI', cta: 'CTA của AI' } });
    }
    if (path === '/video-studio/create/storyboard') return route.fulfill({ json: { scenes: [
      { id: 's1', duration: 6, narration: 'Cảnh một', visualPrompt: 'v1' }, { id: 's2', duration: 6, narration: 'Cảnh hai', visualPrompt: 'v2' },
    ] } });
    if (path === '/video-studio/create/from-url') return route.fulfill({ json: { projectId: 'b'.repeat(32), product: { title: 'Bình giữ nhiệt' }, referenceFileNames: ['a.png'] } });
    if (path === '/video-studio/create/script-angles') return route.fulfill({ json: { scripts: [] } });
    if (path === '/video-studio/create/render') return route.fulfill({ json: { id: 'a'.repeat(32), jobsAhead: 0 } });
    if (path.startsWith('/video-studio/jobs/')) {
      polls++;
      return jobLost
        ? route.fulfill({ status: 404, json: { error: 'Không có việc này' } })
        : route.fulfill({ json: { status: 'running', logs: ['đang dựng'] } });
    }
    if (path === '/api/state') return route.fulfill({ json: { accounts: [], jobs: [], logs: [], settings: {}, stats: {}, bridge: { queued: 0 }, platforms: [], posts: [] } });
    return route.fulfill({ json: {} });
  });

  const tab = (name: string) => page.getByRole('navigation', { name: 'Điều hướng Video Studio' }).getByRole('link', { name }).click();
  const hook = page.getByLabel('Câu mở (Hook)');
  const askScript = page.getByRole('button', { name: /AI đề xuất kịch bản|AI đang lên content/ });

  await page.goto('http://localhost/video-studio');
  await tab('Tạo video');
  await page.getByRole('radio', { name: 'Video dài' }).click();
  await page.getByLabel('Chủ đề video dài').fill('Cây cảnh mini');

  // P2-076: đổi tab khi AI đang viết thì yêu cầu vẫn được theo dõi và nội dung sửa sau đó không bị ghi đè.
  await askScript.click();
  await tab('Nghiên cứu thị trường');
  await tab('Tạo video');
  assert.equal(await askScript.isDisabled(), true, 'quay lại vẫn thấy AI đang chạy');
  await hook.fill('Tôi tự viết');
  script.resolve();
  await page.getByText(/không được áp dụng/).waitFor();
  assert.equal(await hook.inputValue(), 'Tôi tự viết');
  assert.equal(await page.getByLabel('Chủ đề video dài').inputValue(), 'Cây cảnh mini');

  script = Promise.withResolvers<void>();
  await askScript.click();
  await tab('Nghiên cứu thị trường');
  script.resolve();
  await tab('Tạo video');
  await page.getByText(/AI đã lên xong content/).waitFor();
  assert.equal(await hook.inputValue(), 'Hook của AI');

  // P2-081: backend khởi động lại giữa lúc xuất thì giao diện thôi chờ và cho xuất lại.
  await page.getByRole('button', { name: /AI tạo danh sách scene/ }).click();
  await page.getByRole('button', { name: /Ghép & edit video dài/ }).click();
  await page.getByRole('button', { name: 'Ghép & xuất video dài MP4' }).click();
  await page.getByRole('button', { name: 'Dừng xuất' }).waitFor();
  jobLost = true;
  await page.getByText(/Máy chủ đã khởi động lại/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Ghép & xuất video dài MP4' }).isEnabled(), true);
  const settled = polls;
  await page.waitForTimeout(3000);
  assert.equal(polls, settled, 'không hỏi tiếp việc đã mất');

  // P2-077: tải lại trang giữ bản nháp; "Dự án mới" bỏ nó.
  await page.reload();
  await tab('Tạo video');
  await page.getByRole('button', { name: 'Ghép & xuất video dài MP4' }).waitFor();
  await page.getByRole('button', { name: /Kịch bản & ảnh mẫu/ }).click();
  assert.equal(await hook.inputValue(), 'Hook của AI');
  // P2-078: nhập link sản phẩm tạo dự án mới, cảnh trỏ tới tệp của dự án cũ phải bỏ.
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!).draft);
  assert.equal((await stored()).scenes.length, 2);
  await page.getByRole('radio', { name: 'sản phẩm' }).click();
  await page.getByLabel('Dán link sản phẩm').fill('https://shopee.vn/demo');
  await page.getByRole('button', { name: 'Lấy thông tin' }).click();
  await page.getByText(/Đã lấy 1 ảnh mẫu/).waitFor();
  const imported = await stored();
  assert.deepEqual([imported.projectId, imported.scenes, imported.exportedFile], ['b'.repeat(32), [], '']);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Dự án mới' }).click();
  await page.getByRole('radio', { name: 'Video dài' }).click();
  assert.equal(await page.getByLabel('Chủ đề video dài').inputValue(), '');
  await page.reload();
  await tab('Tạo video');
  await page.getByRole('radio', { name: 'Video dài' }).click();
  assert.equal(await page.getByLabel('Chủ đề video dài').inputValue(), '');

  assert.deepEqual(errors, []);
  console.log('Passed Video Studio tab switching, lost render job and draft restore');
} finally {
  await browser.close();
}
