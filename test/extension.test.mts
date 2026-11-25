import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
// Mã nguồn extension là TS thuần (không chạm chrome.* lúc nạp) nên Node đọc thẳng được.
import { missingRequired, platformFromUrl } from '../frontend/extension/src/platforms/registry.ts';
import { allPhones, intentScore } from '../frontend/extension/src/shared/lead-text.ts';
import { extractPosts } from '../frontend/extension/src/content/fb-parse.ts';

const dist = new URL('../frontend/extension/dist/', import.meta.url);
const zipUrl = new URL('../frontend/assets/channelcue-extension.zip', import.meta.url);

test('nền tảng: nhận diện theo host, Gemini không còn lấy cookie', () => {
  assert.equal(platformFromUrl('https://www.facebook.com/groups/1'), 'facebook');
  assert.equal(platformFromUrl('https://chat.zalo.me/'), 'zalo');
  assert.equal(platformFromUrl('https://gemini.google.com/app'), null);
  assert.equal(platformFromUrl('https://muse.ai/'), 'muse');
  assert.equal(platformFromUrl('https://www.meta.ai/'), 'muse');
  assert.equal(platformFromUrl('https://mail.google.com/'), null);
  assert.equal(platformFromUrl('không phải url'), null);
});

test('nền tảng: cookie phiên ChatGPT tách .0/.1 vẫn tính là đã đăng nhập', () => {
  assert.deepEqual(missingRequired('chatgpt', { '__Secure-next-auth.session-token.0': 'a', '__Secure-next-auth.session-token.1': 'b' }), []);
  assert.deepEqual(missingRequired('chatgpt', {}), ['__Secure-next-auth.session-token']);
  assert.deepEqual(missingRequired('facebook', { c_user: '1' }), ['xs']);
});

test('SĐT và ý định: số viết cách quãng, +84, trùng một lần; mua > bán', () => {
  assert.deepEqual(allPhones('gọi 0987 654 321 hoặc +84901234567, lặp 0987654321').sort(), ['0901234567', '0987654321']);
  assert.deepEqual(allPhones('không có số'), []);
  assert.equal(intentScore('cần mua gấp, báo giá giúp').kind, 'buyer');
  assert.equal(intentScore('chuyên bán sỉ, đại lý').kind, 'seller');
});

test('fb-parse: bóc bài từ JSON GraphQL theo hình dạng dữ liệu', () => {
  const data = { data: { node: { message: { text: 'Cần mua laptop, SĐT 0912345678' }, actors: [{ name: 'An Nguyen' }], permalink_url: 'https://www.facebook.com/groups/123/posts/456/?__cft__[0]=x' } } };
  const [post] = extractPosts(data);
  assert.equal(post.author, 'An Nguyen');
  assert.deepEqual(post.phones, ['0912345678']);
  assert.equal(post.intent, 'buyer');
  assert.equal(post.postUrl, 'https://www.facebook.com/groups/123/posts/456/');
});

test('build: manifest trỏ tới tệp có thật, content script không còn import/export', async (t) => {
  if (!existsSync(new URL('manifest.json', dist))) return t.skip('chưa chạy npm run build:extension');
  const manifest = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
  const files = new Set<string>([
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_page,
    ...Object.values<string>(manifest.icons),
    ...manifest.content_scripts.flatMap((c: { js: string[] }) => c.js),
  ]);
  for (const f of files) assert.ok(existsSync(new URL(f, dist)), `thiếu ${f} trong dist`);
  for (const f of ['content.js', 'scan.js', 'net-hook.js', 'popup.js', 'options.js']) {
    const src = await readFile(new URL(f, dist), 'utf8');
    assert.doesNotMatch(src, /^\s*(import|export)\s/m, `${f} còn import/export`);
  }
  // executeScript({files}) trong tasks/tabs.ts dùng đúng hai tên này.
  assert.ok(existsSync(new URL('content.js', dist)) && existsSync(new URL('scan.js', dist)));
  assert.ok(manifest.host_permissions.includes('https://chatgpt.com/*'));
  assert.ok(manifest.host_permissions.includes('https://muse.ai/*'));
});

test('zip: có đủ tệp của dist (đọc danh mục trung tâm)', async () => {
  const buf = await readFile(zipUrl);
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'không phải zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    names.push(buf.toString('utf8', p + 46, p + 46 + n));
    p += 46 + n + extra + comment;
  }
  for (const f of ['manifest.json', 'background.js', 'content.js', 'scan.js', 'net-hook.js', 'popup.html', 'options.html']) {
    assert.ok(names.includes(f), `zip thiếu ${f}`);
  }
});
