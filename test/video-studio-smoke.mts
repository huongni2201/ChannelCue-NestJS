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
  let jobDone = false;
  let polls = 0;
  let aiTab = false;
  let remixBody: any = null;
  let remixStopped = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    if (path === '/video-studio/machine') return route.fulfill({ json: {
      folder: '', browserAI: { ready: true, provider: 'fake', problem: '' },
      capabilities: { scriptAI: true, aiImage: false, videoAi: false, exportVideo: true },
    } });
    if (path === '/video-studio/providers') return route.fulfill({ json: { enabled: aiTab, providers: [] } });
    if (path === '/video-studio/search') return route.fulfill({ json: { total: 2, provider: 'fake', report: { text: '## Tóm tắt' }, items: [
      { link: 'https://www.tiktok.com/@a/video/1', platform: 'tiktok', title: 'Video một', views: 10 },
      { link: 'https://www.kuaishou.com/short-video/x', platform: 'kuaishou', title: 'Video hai', views: 5 },
    ] } });
    if (path === '/video-studio/remix') { remixBody = req.postDataJSON(); return route.fulfill({ json: { ok: true, jobId: 'c'.repeat(32) } }); }
    if (path === '/video-studio/results') return route.fulfill({ json: { items: [], recentJobs: remixBody ? [{ id: 'c'.repeat(32), status: remixStopped ? 'stopped' : 'running', last: 'Đang tải video…', description: 'Dựng lại: Váy' }] : [] } });
    if (path === `/video-studio/jobs/${'c'.repeat(32)}/stop`) { remixStopped = true; return route.fulfill({ json: { status: 'stopped', logs: [] } }); }
    if (path === '/video-studio/requests') return route.fulfill({ json: { jobs: [] } });
    if (path === '/video-studio/create/video-prompt') return route.fulfill({ json: { text: '=== Clip 1/1 ===\nPROMPT-GIA' } });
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
        : route.fulfill({ json: jobDone ? { status: 'completed', file: '/files/old-project.mp4', logs: ['xong'] } : { status: 'running', logs: ['đang dựng'] } });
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
  // Ảnh tạo lại thì video cũ bị đánh dấu lỗi thời, chủ vẫn lấy lại được.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!);
    saved.draft.step = 3;
    Object.assign(saved.draft.scenes[0], { sceneImageFileName: 'n.png', sceneImageUrl: '/n.png', sceneVideoFileName: 'o.mp4', sceneVideoUrl: '/o.mp4', videoStale: true });
    localStorage.setItem('channelcue.videoStudio.createDraft', JSON.stringify(saved));
  });
  await page.reload();
  await tab('Tạo video');
  const stale = page.getByText('Video này làm từ ảnh cũ');
  await stale.waitFor();
  await page.getByRole('button', { name: 'Vẫn dùng video cũ' }).click();
  await stale.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /Kịch bản & ảnh mẫu/ }).click();
  // P2-078: nhập link sản phẩm tạo dự án mới, cảnh trỏ tới tệp của dự án cũ phải bỏ.
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!).draft);
  assert.equal((await stored()).scenes.length, 2);
  // Đang xuất dự án này mà nhập sản phẩm khác: MP4 của dự án cũ không được gắn vào dự án mới.
  jobLost = false;
  await page.getByRole('button', { name: /Ghép & edit video dài/ }).click();
  await page.getByRole('button', { name: 'Ghép & xuất video dài MP4' }).click();
  await page.getByRole('button', { name: 'Dừng xuất' }).waitFor();
  await page.getByRole('button', { name: /Kịch bản & ảnh mẫu/ }).click();
  await page.getByRole('radio', { name: 'sản phẩm' }).click();
  await page.getByLabel('Dán link sản phẩm').fill('https://shopee.vn/demo');
  await page.getByRole('button', { name: 'Lấy thông tin' }).click();
  await page.getByText(/Đã lấy 1 ảnh mẫu/).waitFor();
  const imported = await stored();
  assert.deepEqual([imported.projectId, imported.scenes, imported.exportedFile], ['b'.repeat(32), [], '']);
  const done = page.waitForResponse((r) => r.url().includes('/video-studio/jobs/'));
  jobDone = true;
  await done;
  await page.waitForTimeout(500);
  assert.equal((await stored()).exportedFile, '', 'MP4 của dự án cũ lọt vào dự án mới');

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Dự án mới' }).click();
  await page.getByRole('radio', { name: 'Video dài' }).click();
  assert.equal(await page.getByLabel('Chủ đề video dài').inputValue(), '');
  await page.reload();
  await tab('Tạo video');
  await page.getByRole('radio', { name: 'Video dài' }).click();
  assert.equal(await page.getByLabel('Chủ đề video dài').inputValue(), '');

  // Chưa có tài khoản tạo video vẫn nhờ AI viết prompt và sao chép được cả khối.
  aiTab = true;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.reload();
  await tab('Tạo bằng AI');
  await page.getByLabel('Mô tả video').fill('Người mẫu mặc áo dài đi chợ Tết');
  await page.getByRole('button', { name: 'AI viết prompt' }).click();
  await page.getByRole('button', { name: 'Copy tất cả' }).click();
  await page.getByText('Đã sao chép tất cả prompt.').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /PROMPT-GIA/);

  // Nghiên cứu → tải và dựng lại → dừng ở Thư viện.
  await page.goto('http://localhost/video-studio');
  await page.getByLabel('Ngành hoặc sản phẩm').fill('Váy');
  await page.getByLabel('Ngày đăng').selectOption('3');
  await page.getByRole('button', { name: 'Lập báo cáo nghiên cứu' }).click();
  const remix = page.getByRole('button', { name: 'Tải và dựng lại' });
  await remix.waitFor();
  assert.equal(await remix.count(), 1, 'Kuaishou không có nút tải');
  await remix.click();
  const begin = page.getByRole('button', { name: 'Bắt đầu' });
  assert.equal(await begin.isDisabled(), true, 'chưa xác nhận quyền thì chưa gửi được');
  await page.getByLabel('Sản phẩm của bạn').fill('Váy đen');
  await page.getByLabel('Tôi có quyền dùng video này').check();
  await page.screenshot({ path: process.env.REMIX_SHOT || undefined, fullPage: true });
  await begin.click();
  await page.getByRole('button', { name: 'Xem ở Thư viện video' }).click();
  assert.deepEqual(remixBody, { url: 'https://www.tiktok.com/@a/video/1', frame: 3, rights: true, product: 'Váy đen', sales: '', cta: '' });
  await page.getByRole('button', { name: 'Dừng', exact: true }).click();
  await page.getByText('Đã dừng').waitFor();

  assert.deepEqual(errors, []);
  console.log('Passed Video Studio tab switching, lost render job and draft restore');
} finally {
  await browser.close();
}
