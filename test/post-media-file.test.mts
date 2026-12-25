import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-post-media-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { MEDIA_DIR } = await import('../dist/backend/infrastructure/media.js');
const { createPost } = await import('../dist/backend/modules/social/social/posts.js');
const { mediaPaths } = await import('../dist/backend/modules/social/social/browser.js');
mkdirSync(MEDIA_DIR, { recursive: true });

const targets = [{ accountId: 'a1', type: 'page', targetId: '10' }];

test('bài giữ url tệp trên đĩa, bỏ url lạ', withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().accounts.push({ id: 'a1', platform: 'facebook', label: 'A' } as any);
    const good = createPost({ content: 'x', targets, media: [{ name: 'a.mp4', type: 'video/mp4', url: '/media/sheet-1.mp4' }] });
    assert.equal(good.media![0].url, '/media/sheet-1.mp4');
    assert.equal(good.media![0].dataUrl, '');
    const bad = createPost({ content: 'x', targets, media: [{ name: 'a', type: 'image/png', dataUrl: 'data:image/png;base64,AA==', url: '/media/../secret' }] });
    assert.match(bad.media![0].url!, /^\/media\/post-[0-9a-f]{32}\.png$/);   // url lạ bị bỏ, ảnh được ghi ra tệp mới
  } finally {
    await store.flushDb();
  }
}));

test('mediaPaths dùng thẳng tệp trên đĩa, không chép', async () => {
  writeFileSync(path.join(MEDIA_DIR, 'sheet-1.mp4'), 'v');
  assert.deepEqual(await mediaPaths([{ type: 'video/mp4', url: '/media/sheet-1.mp4' }]), [path.join(MEDIA_DIR, 'sheet-1.mp4')]);
});

test('mediaPaths báo rõ khi tệp đã bị xoá', async () => {
  await assert.rejects(mediaPaths([{ type: 'video/mp4', url: '/media/mat.mp4' }]), /tệp ảnh\/video đã bị xoá khỏi máy/);
});

test('mediaPaths vẫn nhận base64 cũ', async () => {
  const [file] = await mediaPaths([{ name: 'a.png', type: 'image/png', dataUrl: 'data:image/png;base64,QQ==' }]);
  assert.equal(readFileSync(file, 'utf8'), 'A');
});
