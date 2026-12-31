import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { RM_RETRY, tryClean } from './ai-edit.mjs';
import { resolveFfmpegCommand } from './service.mjs';

/** Số tệp tối đa một lượt hỏi AI nhận (xem `askAiJson` và `attachFiles`). */
export const MAX_AI_FILES = 4;
/** Bằng số cảnh của video dài nhất; 4 tấm 3×3 chứa vừa. */
export const MAX_PHOTOS = 32;
const COLS = 3;
const CELL = 512;

async function tile(files: string[], out: string): Promise<void> {
  const { bin, prefixArgs } = resolveFfmpegCommand();
  const cells = files.map((_, i) => `[${i}:v]scale=${CELL}:${CELL}:force_original_aspect_ratio=decrease,pad=${CELL}:${CELL}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgb24[c${i}]`);
  const filter = `${cells.join(';')};${files.map((_, i) => `[c${i}]`).join('')}concat=n=${files.length}:v=1:a=0,tile=${COLS}x${COLS}[out]`;
  await promisify(execFile)(bin, [...prefixArgs, '-y', '-v', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', out], { timeout: 60_000, windowsHide: true });
}

/**
 * Đưa mọi ảnh cho AI xem trong giới hạn tệp: quá giới hạn thì ghép thành tấm lưới 3×3, xoá sau khi dùng.
 * `legend` nói cho AI biết ảnh số mấy nằm ở đâu.
 */
export async function withPhotos<T>(photos: string[], use: (files: string[], legend: string) => Promise<T>, maxFiles = MAX_AI_FILES): Promise<T> {
  const all = photos.slice(0, MAX_PHOTOS);
  if (all.length <= maxFiles) return use(all, `Ảnh đính kèm được đánh số 1–${all.length} theo thứ tự đính kèm.`);
  const count = Math.ceil(all.length / (COLS * COLS));
  const start = (i: number) => Math.floor((i * all.length) / count);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-photos-'));
  try {
    const files: string[] = [];
    const legend = [`Có ${all.length} ảnh, ghép thành ${count} tệp lưới ${COLS} cột, đọc từ trái sang phải, từ trên xuống dưới:`];
    for (let i = 0; i < count; i++) {
      const file = path.join(dir, `anh-${i + 1}.png`);
      await tile(all.slice(start(i), start(i + 1)), file);
      files.push(file);
      legend.push(`- Tệp ${i + 1}: ảnh ${start(i) + 1}–${start(i + 1)}`);
    }
    return await use(files, legend.join('\n'));
  } finally {
    tryClean(() => fs.rmSync(dir, RM_RETRY));
  }
}
