// Tệp tạm của lượt dựng và ô storyboard cũ được dọn; cắt ảnh không chặn server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const data = mkdtempSync(path.join(os.tmpdir(), 'cc-video-clean-'));
process.env.VIDEO_STUDIO_DATA = data;
after(() => rmSync(data, { recursive: true, force: true }));

const { removeJobFiles, sliceGrid, PUBLIC_DIR } = await import('../dist/backend/modules/video-studio/service.mjs');
const { dropOldSheetFiles } = await import('../dist/backend/modules/video-studio/controllers/storyboard.controller.mjs');
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;

test('việc kết thúc: bỏ spec và thư mục tư liệu', () => {
  const spec = path.join(data, '.spec-a.json');
  writeFileSync(spec, '{}');
  mkdirSync(path.join(PUBLIC_DIR, 'jobs', 'a'), { recursive: true });
  removeJobFiles('a', spec);
  assert.deepEqual([existsSync(spec), existsSync(path.join(PUBLIC_DIR, 'jobs', 'a'))], [false, false]);
});

test('tạo lại bảng: chỉ còn bảng và ô mới, bảng khác giữ nguyên', () => {
  const dir = path.join(data, 'p');
  mkdirSync(dir);
  const keep = ['sb-sheet-0-bbbbbbbbbb.png', 'sb-s0-bbbbbbbbbb-t00.png', 'sb-sheet-1-aaaaaaaaaa.png', 'sb-s1-aaaaaaaaaa-t00.png', 'logo.png'];
  for (const name of [...keep, 'sb-sheet-0-aaaaaaaaaa.png', 'sb-s0-aaaaaaaaaa-t00.png']) writeFileSync(path.join(dir, name), 'x');
  dropOldSheetFiles(dir, 0, 'bbbbbbbbbb', 'sb-sheet-0-bbbbbbbbbb.png');
  assert.deepEqual(readdirSync(dir).sort(), keep.sort());
});

test('cắt lưới ảnh chạy nền, event loop không bị chặn', async () => {
  const image = path.join(data, 'grid.png');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', image]);
  let ticked = false;
  setImmediate(() => { ticked = true; });
  const tiles = await sliceGrid(image, data, 'tile', 2);
  assert.equal(tiles.length, 4);
  assert.equal(ticked, true);
  assert.ok(existsSync(path.join(data, tiles[3].fileName)));
});
