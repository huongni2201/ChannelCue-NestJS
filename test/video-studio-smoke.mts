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
  let aiTab = false;
  let remixBody: any = null;
  let remixStopped = false;
  let editBody: any = null;
  const library = { videos: ['d', 'e'], projects: ['1', '2'] };
  const deleted: string[] = [];
  const voiceLibrary = { installed: true, defaultVoice: 'Trúc Ly', lost: [], voices: [
    { name: 'Trúc Ly', description: 'Nữ · Bắc · Phong cách tự nhiên', clone: false }, { name: 'Thái Sơn', description: 'Nam · Nam · Phong cách kể chuyện', clone: false },
  ] };
  const previews: any[] = [];
  let cloneQuery: any = null;
  // 20 giây im lặng, PCM 8 bit 8 kHz.
  const silentWav = Buffer.concat([Buffer.from('UklGRiRxAgBXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQBxAgA=', 'base64'), Buffer.alloc(160_000, 128)]);
  await page.route('**/*', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.resourceType() === 'document') return route.fulfill({ path: 'frontend/build/index.html', contentType: 'text/html' });
    if (path === '/video-studio/machine') return route.fulfill({ json: {
      folder: '', browserAI: { ready: true, provider: 'fake', problem: '' },
      capabilities: { scriptAI: true, aiImage: false, videoAi: false, exportVideo: true, videoEdit: true, defaultVoice: 'Trúc Ly', voices: [{ name: 'Trúc Ly', description: 'Nữ · Bắc' }, { name: 'Thục Đoan', description: 'Nữ · Nam' }] },
    } });
    if (path === '/video-studio/voices') return route.fulfill({ json: voiceLibrary });
    if (path === '/video-studio/voices/preview') {
      previews.push(req.postDataJSON());
      return previews.length === 1 ? route.fulfill({ json: { url: '/voices/preview/a.wav' } }) : route.fulfill({ status: 400, json: { error: 'giọng giả lỗi' } });
    }
    if (path === '/video-studio/voices/preview/a.wav') return route.fulfill({ body: silentWav, contentType: 'audio/wav' });
    if (path === '/video-studio/voices/default') { voiceLibrary.defaultVoice = req.postDataJSON().name; return route.fulfill({ json: { ok: true } }); }
    if (path === '/video-studio/voices/clone') {
      cloneQuery = Object.fromEntries(new URL(req.url()).searchParams);
      voiceLibrary.voices.push({ name: cloneQuery.name, description: 'Nữ · Nam · Giọng clone', clone: true });
      return route.fulfill({ json: { ok: true, name: cloneQuery.name } });
    }
    if (path === '/video-studio/providers') return route.fulfill({ json: { enabled: aiTab, providers: [] } });
    if (path === '/video-studio/search') return route.fulfill({ json: { total: 2, provider: 'fake', report: { text: '## Tóm tắt' }, items: [
      { link: 'https://www.tiktok.com/@a/video/1', platform: 'tiktok', title: 'Video một', views: 10 },
      { link: 'https://www.kuaishou.com/short-video/x', platform: 'kuaishou', title: 'Video hai', views: 5 },
    ] } });
    if (path === '/video-studio/remix') { remixBody = req.postDataJSON(); return route.fulfill({ json: { ok: true, jobId: 'c'.repeat(32) } }); }
    if (path === '/video-studio/create/final-edit') { editBody = req.postDataJSON(); return route.fulfill({ status: 400, json: { error: 'giả lập' } }); }
    if (path === '/video-studio/results') return route.fulfill({ json: { items: library.videos.map((c) => ({ file: `/files/${c.repeat(32)}.mp4`, timestamp: 1, size: 5e6 })), recentJobs: remixBody ? [{ id: 'c'.repeat(32), status: remixStopped ? 'stopped' : 'running', last: 'Đang tải video…', description: 'Dựng lại: Váy' }] : [] } });
    if (path === `/video-studio/jobs/${'c'.repeat(32)}/stop`) { remixStopped = true; return route.fulfill({ json: { status: 'stopped', logs: [] } }); }
    if (req.method() === 'DELETE') {
      deleted.push(path);
      if (path.includes('/files/')) library.videos.shift(); else library.projects.shift();
      return route.fulfill({ json: { ok: true } });
    }
    if (path === '/video-studio/create/projects') return route.fulfill({ json: { projects: library.projects.map((c) => ({ id: c.repeat(32), topic: `Dự án ${c}`, files: 2, size: 3e6, timestamp: 1, cover: '' })) } });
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
    if (path === '/video-studio/create/prompt-preview') return route.fulfill({ json: { prompt: 'PROMPT-CANH' } });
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

  // Copy prompt của cảnh đúng bằng prompt máy chủ trả; video dài không còn bước ghép.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: /AI tạo danh sách scene/ }).click();
  await page.getByText('Cảnh một').first().waitFor();
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!);
    saved.draft.step = 3;
    Object.assign(saved.draft.scenes[0], { sceneImageFileName: 'n.png', sceneImageUrl: '/n.png' });
    localStorage.setItem('channelcue.videoStudio.createDraft', JSON.stringify(saved));
  });
  await page.reload();
  await tab('Tạo video');
  await page.getByRole('button', { name: 'Copy prompt' }).first().click();
  await page.getByText('Đã sao chép prompt.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'PROMPT-CANH');
  assert.equal(await page.getByRole('button', { name: /xuất MP4|Ghép/ }).count(), 0);

  // P2-077: tải lại trang giữ bản nháp; "Dự án mới" bỏ nó.
  await page.reload();
  await tab('Tạo video');
  await page.getByRole('button', { name: /Kịch bản & ảnh mẫu/ }).click();
  assert.equal(await hook.inputValue(), 'Hook của AI');
  // Ảnh tạo lại thì video cũ bị đánh dấu lỗi thời, chủ vẫn lấy lại được.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!);
    saved.draft.step = 3;
    Object.assign(saved.draft.scenes[0], { sceneVideoFileName: 'o.mp4', sceneVideoUrl: '/o.mp4', videoStale: true });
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
  await page.getByRole('radio', { name: 'sản phẩm' }).click();
  await page.getByLabel('Dán link sản phẩm').fill('https://shopee.vn/demo');
  await page.getByRole('button', { name: 'Lấy thông tin' }).click();
  await page.getByText(/Đã lấy 1 ảnh mẫu/).waitFor();
  const imported = await stored();
  assert.deepEqual([imported.projectId, imported.scenes], ['b'.repeat(32), []]);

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
  await page.getByLabel('Giọng đọc').selectOption('Thục Đoan');
  await page.getByLabel('Tôi có quyền dùng video này').check();
  await page.screenshot({ path: process.env.REMIX_SHOT || undefined, fullPage: true });
  await begin.click();
  await page.getByRole('button', { name: 'Xem ở Thư viện video' }).click();
  assert.deepEqual(remixBody, { url: 'https://www.tiktok.com/@a/video/1', frame: 3, rights: true, product: 'Váy đen', sales: '', cta: '', voice: 'Thục Đoan' });
  await page.getByRole('button', { name: 'Dừng', exact: true }).click();
  await page.getByText('Đã dừng').waitFor();

  // Xoá video và dự án cũ: bấm Huỷ thì không gửi gì, đồng ý thì xoá đúng mục.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Xoá', exact: true }).first().click();
  assert.deepEqual(deleted, []);
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Xoá', exact: true }).first().click();
  await page.getByText('Video đã xuất (1)').waitFor();
  await page.getByRole('button', { name: 'Xoá dự án' }).first().click();
  await page.getByText('Dự án trên máy (1)').waitFor();
  assert.deepEqual(deleted, [`/video-studio/files/${'d'.repeat(32)}.mp4`, `/video-studio/create/projects/${'1'.repeat(32)}`]);
  await page.screenshot({ path: process.env.LIBRARY_SHOT || undefined, fullPage: true });

  // Bước 5: giọng chọn cho video được giữ qua tải lại trang và gửi kèm yêu cầu dựng.
  await tab('Tạo video');
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('channelcue.videoStudio.createDraft')!);
    Object.assign(saved.draft, {
      createType: 'product', step: 5, productDuration: 10,
      scenes: [1, 2, 3, 4].map((n) => ({ id: `s${n}`, duration: 2.5, narration: `Lời ${n}`, visualPrompt: 'v' })),
      storyboardSheets: [{ sheetIndex: 0, status: 'ready', videoStatus: 'ready', videoFileName: 'v.mp4', videoUrl: '/v.mp4' }],
    });
    localStorage.setItem('channelcue.videoStudio.createDraft', JSON.stringify(saved));
  });
  await page.reload();
  await tab('Tạo video');
  await page.getByLabel('Giọng đọc').selectOption('Thục Đoan');
  await page.reload();
  await tab('Tạo video');
  assert.equal(await page.getByLabel('Giọng đọc').inputValue(), 'Thục Đoan');
  await page.screenshot({ path: process.env.VOICE_SHOT || undefined, fullPage: true });
  await page.getByRole('button', { name: 'Ghép và dựng bằng Antigravity' }).click();
  await page.getByText(/giả lập/).first().waitFor();
  assert.equal(editBody.brief.voice, 'Thục Đoan');

  await tab('Giọng đọc');
  await page.getByLabel('Câu nghe thử').fill('Xin chào');
  await page.getByRole('button', { name: 'Nghe thử Thái Sơn' }).click();
  const stopButton = page.getByRole('button', { name: 'Dừng Thái Sơn' });
  await stopButton.filter({ hasText: /^Dừng$/ }).waitFor();
  assert.deepEqual(previews, [{ voice: 'Thái Sơn', text: 'Xin chào' }]);
  await stopButton.click();
  await page.getByRole('button', { name: 'Nghe thử Trúc Ly' }).click();
  await page.getByText('giọng giả lỗi').waitFor();
  await page.getByRole('button', { name: 'Đặt Thái Sơn làm mặc định' }).click();
  await page.getByRole('button', { name: 'Đặt Trúc Ly làm mặc định' }).waitFor();
  await page.getByLabel(/^Giới tính/).selectOption('Nữ');
  assert.equal(await page.getByText('Thái Sơn', { exact: true }).count(), 0);
  await page.getByLabel(/^Giới tính/).selectOption('');
  await page.getByRole('button', { name: 'Clone giọng', exact: true }).click();
  await page.getByLabel('Tệp ghi âm').setInputFiles({ name: 'hoa.wav', mimeType: 'audio/wav', buffer: silentWav });
  await page.getByLabel('Tên giọng').fill('Chị Hoa');
  await page.getByLabel('Miền của giọng').selectOption('Nam');
  const cloneButton = page.getByRole('button', { name: 'Clone giọng này' });
  assert.equal(await cloneButton.isDisabled(), true, 'chưa xác nhận quyền thì chưa clone');
  await page.getByLabel(/đã đồng ý/).check();
  await page.screenshot({ path: process.env.CLONE_SHOT || undefined, fullPage: true });
  await cloneButton.click();
  await page.getByRole('button', { name: 'Xoá giọng Chị Hoa' }).waitFor();
  await page.screenshot({ path: process.env.VOICES_SHOT || undefined, fullPage: true });
  assert.deepEqual(cloneQuery, { name: 'Chị Hoa', gender: 'Nữ', region: 'Nam', rights: '1' });

  assert.deepEqual(errors, []);
  console.log('Passed Video Studio tab switching, prompt copy and draft restore');
} finally {
  await browser.close();
}
